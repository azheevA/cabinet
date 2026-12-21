# Recovery пакета 2D после неудачной миграции

Дата фиксации состояния: 21 декабря 2026 г.

## Подтверждённое состояние

- `bun run db:generate` остановился на Prisma P1012: составная relation `SupplierPurchaseOrderItem → ProcurementAllocation` была объявлена 1:1, но defining side не имел compound unique.
- `bun run db:deploy` создал незавершённую запись в `_prisma_migrations` для `20261221200000_add_supplier_purchase_orders`.
- Проверка локальной PostgreSQL показала `finished_at = NULL`, `rolled_back_at = NULL`, `logs = NULL`; таблицы `SupplierPurchaseOrder`, `SupplierPurchaseOrderItem`, индекс allocation и generation function отсутствуют.
- Это подтверждает, что DDL не остался в БД. Исходная SQL-ошибка не сохранена в `logs`, поэтому её точная первая команда пока неизвестна.

## Исправление Prisma / SQL

`SupplierPurchaseOrderItem` использует `@@unique([allocationId, allocationOrganizationId])`; миграция создаёт тот же составной unique index и использует ту же пару в `ON CONFLICT`. Не возвращать `@unique` только на `allocationId`.

Первая SQL-проба после этого исправления обнаружила вторую независимую ошибку: имя отложенного constraint trigger `SupplierPurchaseOrder_total_check` совпадало с именем CHECK constraint на той же таблице. PostgreSQL хранит constraint triggers в пространстве имён ограничений отношения и отклонил повторное имя. Trigger переименован в `SupplierPurchaseOrder_total_deferred_trigger`; обычный CHECK constraint остаётся `SupplierPurchaseOrder_total_check`.

Также длинное имя уникального индекса `SupplierPurchaseOrder_id_organizationId_procurementRequestId_key` заменено на явное короткое `SupplierPurchaseOrder_id_org_request_key` и синхронизировано с Prisma через `map`, чтобы PostgreSQL не обрезал идентификатор до 63 байт.

## Безопасная проверка SQL перед повторным deploy

Запускать только из корня проекта и только против локального контейнера `buyer-cabinet-db` / базы `buyer_cabinet`. Команда удаляет `BEGIN` и `COMMIT` из копии SQL, оборачивает её в транзакцию и завершает `ROLLBACK`; схема БД не сохраняется.

```powershell
$migrationPath = ".\prisma\migrations\20261221200000_add_supplier_purchase_orders\migration.sql"
$probePath = ".\.tmp-2d-migration-probe.sql"
$sql = Get-Content -LiteralPath $migrationPath -Raw
$beginPattern = [regex]::new('(?im)^\s*BEGIN;\s*')
$sql = $beginPattern.Replace($sql, '', 1)
$commitPattern = [regex]::new('(?im)^\s*COMMIT;\s*$')
$sql = $commitPattern.Replace($sql, '')
$probeSql = "BEGIN;`n$sql`nROLLBACK;`n"
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText((Join-Path $PWD $probePath), $probeSql, $utf8NoBom)

docker cp $probePath buyer-cabinet-db:/tmp/2d-migration-probe.sql
docker exec buyer-cabinet-db psql -U cabinet -d buyer_cabinet -v ON_ERROR_STOP=1 -f /tmp/2d-migration-probe.sql
Remove-Item -LiteralPath $probePath
```

Если команда показывает первую SQL-ошибку, остановиться и исправить её; не выполнять `migrate resolve` и `db:deploy`. Проба должна завершиться строкой `ROLLBACK` без `ERROR`. NOTICE об обрезке идентификатора после этого фикса больше не ожидается.

Если SQL-проба завершается без ошибки и последняя команда — `ROLLBACK`, сначала выполнить:

```powershell
bunx prisma migrate resolve --rolled-back 20261221200000_add_supplier_purchase_orders
```

Затем повторно применить миграцию:

```powershell
bun run db:generate
bun run db:deploy
bun run ci
```

Ожидаемый набор после добавления регрессионных unit tests: сверить фактическое количество по выводу Vitest; не считать успешный `db:generate` или SQL-пробу заменой полного CI.

## Запреты

- Не выполнять `prisma migrate reset`.
- Не удалять таблицы предыдущих этапов 1–2C.
- Не редактировать `_prisma_migrations` вручную.
- Не использовать Production / Neon URL; пакет предназначен только для `localhost:5734`.
