# Buyer Cabinet — Handoff

**Дата обновления:** 2 января 2027 г.
**Проект:** Buyer Cabinet — тестовое задание «Личный кабинет покупателя» с развитием в B2B Procurement Workspace
**GitHub:** https://github.com/azheevA/cabinet
**Production:** https://buyer-cabinet-prisma-online.vercel.app/
**Vercel project:** `azheevas-projects/buyer-cabinet`
**Neon project:** `buyer-cabinet-prod`
**Основной remote:** `cabinet`

---

## 1. Текущий статус проекта

Публичный Production deployment работает на Vercel и подключён к Neon PostgreSQL. Основной домен Production изменён с `buyer-cabinet-five.vercel.app` на **`buyer-cabinet-prisma-online.vercel.app`**. Старый домен больше не использовать как canonical или основной URL проекта.

### Текущий статус Procurement Persistence

Этапы 1 и 2A–2D применены к локальной PostgreSQL `localhost:5734`; миграции 2A–2D также применены к Neon Production branch `main` / Primary. Production по последней подтверждённой проверке содержит 6 успешных migration rows (initial + пять persistence migrations), Organization=1, ProcurementRequest=1, ProcurementRequestItem=10; заявка №853933 и все 10 OrderItem сохранены. Пользователь подтвердил восстановление Vercel Production после приведения `DATABASE_URL` (pooled) и `DATABASE_URL_UNPOOLED` (direct) к одному Primary endpoint. Не повторять миграции 2A–2D на Production.

Этап 2E-A завершён: 87 unit + 18 integration + 15 E2E = **120 тестов**. Подробности multi-session / fault-injection тестов — `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.

**Этап 2E-B завершён локально и опубликован в feature-ветке.** Добавлены `SupplierReceipt`, `SupplierReceiptItem`, `SupplierDiscrepancy`, `SupplierPurchaseOrderEvent`, append-only event triggers, tenant-safe связи, idempotent receipt create / post / void SQL functions, discrepancy lifecycle и вычисление fulfillment по posted receipts. После исправления test-fixture cleanup и последовательного запуска файлов Vitest пользователь подтвердил полный `bun run ci`: 97 unit + 27 integration + 15 E2E = **139/139 тестов**, Prisma generate, TypeScript, ESLint и Next.js production build — PASS. Коммит `0d0e46d` (`Add supplier receipts and purchase order events`) успешно отправлен в `cabinet/feat/procurement-persistence`.

**Этап 2E-C завершён и опубликован.** Реализована собственная аутентификация и авторизация без стороннего auth framework. Полный локальный CI после membership-fix: 127 unit + 31 integration + 15 E2E = **173/173**; Prisma generate, TypeScript, ESLint и Next.js production build — PASS. Вручную проверены suspension и повторный вход: прежняя сессия отзывается, suspended-only user не получает новую сессию, `/api/auth/session` возвращает `authenticated: false`. Коммит `b588289` (`Add custom authentication and authorization`) опубликован в `cabinet/feat/procurement-persistence`. Миграция `20261224120000_add_custom_authentication` применена только к локальной PostgreSQL.

**Этап 2E-D завершён локально; полный CI подтверждён.** Добавлены 23 procurement API route-файла с 33 обработчиками для suppliers, requests, offers/revisions, allocations, supplier purchase orders, receipts и discrepancies. Реализованы tenant isolation, capability checks, повторная проверка session/user/membership/role внутри write transactions, CSRF Origin validation, audit actor binding, demo write protection, защита от cross-tenant IDOR и безопасная обработка конфликтов. Последний полный локальный `bun run ci`: 140 unit + 37 integration + 15 E2E = **192/192**; Prisma generate, TypeScript, ESLint и Next.js production build — PASS. Prisma schema не менялась, новые миграции не требуются. Этап 2E-D закоммичен и опубликован: `d2b365d` (`Add protected procurement APIs`) в `cabinet/feat/procurement-persistence`. Полный CI до коммита подтверждён пользователем: 192/192.

**Этап 2F-A завершён и опубликован коммитом `cb24ca5` (`Add persistent procurement workspace`).** Добавлено отдельное защищённое рабочее пространство `/procurement`, tenant-scoped чтение исходных заказов и серверное создание закупочного цикла со snapshot OrderItems. UI использует protected API для suppliers, offers/revisions, allocations и supplier purchase orders. Пользователь подтвердил ручную проверку OWNER в организации `nova`: `/api/auth/session` — authenticated, `/api/procurement/orders` и `/api/procurement/requests` — HTTP 200 с ожидаемыми пустыми списками; публичная демонстрация `/` по-прежнему показывает учебную заявку №853933. Полный локальный CI: 145 unit + 44 integration + 16 E2E = **205/205**; Prisma generate, TypeScript, ESLint и Next.js production build — PASS. Изменений Prisma schema и migrations нет. Production, Preview и Neon не затрагивались. Реальные исходные Orders должны поступать в tenant из upstream/ERP; demo order №853933 намеренно исключён.

**Этап 2F-B — Receipts & Discrepancies Workspace — завершён и опубликован коммитом `56eda6e` (`Add receipts and discrepancies workspace`).** В authenticated workspace `/procurement` подключены создание/редактирование/публикация/отмена DRAFT receipts, управление discrepancy (создание, удаление только в допустимом draft-состоянии, resolve/waive), отображение fulfillment и истории событий PO. Исправлены snapshot оставшегося количества для частичных поступлений, idempotent replay после posting и резервирование строки PO активным DRAFT receipt. Полный локальный `bun run ci`: 150 unit + 45 integration + 16 E2E = **211/211**; Prisma generate, `next typegen && tsc --noEmit`, ESLint и Next.js production build — PASS. Изменений Prisma schema и migrations нет. Коммит запушен в `cabinet/feat/procurement-persistence`. Ручная проверка receipt/discrepancy UI выполнена в составе сквозного сценария 2F-D (см. ниже).

**Этап 2F-C — Upstream Order Ingestion через CSV/XLSX — реализован локально; миграция применена к локальной БД, полный CI и ручной UI smoke test подтверждены.** Добавлены CSV-шаблон, клиентское чтение CSV/XLSX, server-side preview/validation, подтверждаемый атомарный import в active Organization, tenant-safe external identity (`externalIdentityKey` — canonical `organizationId:source:externalId`), SHA-256 payload hash и исходная дата, пропуск точного replay и конфликт на изменённые данные вместо перезаписи. Опциональная `sourceOrderDate` хранится как DATE отдельно от `createdAt` (время импорта). Capability `import_source_orders` предоставляется OWNER, ADMIN и PROCUREMENT_MANAGER. Создаются только `Order`, `Payer`, `OrderItem`; закупочный цикл запускается отдельно. Migration `20261228160000_add_source_order_import_identity` успешно применена только к локальной PostgreSQL `localhost:5734/buyer_cabinet`; `DATABASE_URL` и `DATABASE_URL_UNPOOLED` перед миграцией подтверждены на этот локальный адрес. Установлен `read-excel-file@9.3.32`, `bun.lock` обновлён. Первый полный локальный `bun run ci` для 2F-C: 171 unit + 49 integration + 16 E2E = **236/236**; после отдельного исправления DB constraint итоговый CI составляет **237/237** (см. раздел 6). Ручная проверка 2 января 2027 г.: CSV импортировал тестовый заказ `BC-TEST-ORDER-001` с двумя позициями; идентичный XLSX-файл прошёл preview как exact replay и не создал дубликат. Ограничения MVP: файл до 5 MiB, до 500 строк, первый лист XLSX, только RUB; ERP connector/auto-sync и масштабная batch-обработка не входят.

**Этап 2F-D — ручной сквозной сценарий Procurement Workspace — подтверждён 2 января 2027 г.** На локальной БД и в организации `nova` проверен путь от импортированного source Order до posted receipt и закрытого discrepancy: заказ `BC-TEST-ORDER-001` (2 позиции) → cycle №1 → тестовый supplier `ТЕСТ — Поставщик 2F-D` → две подтверждённые редакции предложений (PVC pipe DN110: 450 RUB × 3; coupling: 120 RUB × 2) → полные allocations 3 и 2 на сумму 1 590 RUB → PO `PO-20270102-00000430` (2 строки) → статусы DRAFT → ISSUED → ACKNOWLEDGED → receipt `RCV-20270102-00000317` с supplier document `SUP-RECEIPT-TEST-001` → post receipt. Для трубы зафиксировано 3 received / 2 accepted / 1 rejected (damage); для coupling — 2 received / 2 accepted. Discrepancy переведён в тип DAMAGE, количество 1, закрыт с disposition «списано». После обновления страницы пользователь подтвердил сохранность цикла, supplier, allocations, суммы, PO FULFILLED, posted receipt, полученных количеств и 9 PO events. Детали discrepancy отображались на предыдущем экране, но не были видны в повторно загруженной сводке — при дальнейшей проверке UI стоит отдельно перепроверить отображение закрытого discrepancy.

**Важная семантика fulfillment:** `FULFILLED` рассчитывается по совокупному `receivedQuantity` из POSTED receipts, а не по `acceptedQuantity`. Поэтому полностью физически поставленное количество может закрыть PO как `FULFILLED`, даже если часть единиц отклонена/повреждена и отражена через discrepancy. Это поведение наблюдалось в 2F-D; до Production release следует отдельно подтвердить, что такое бизнес-определение fulfillment ожидаемо.

**Результат SQL-review миграций:** миграция 2E-B добавляет по одному baseline `CREATED` event для существовавших PO с metadata `baseline=true` и `historyBeforeMigrationAvailable=false`; коммерческие snapshots PO не переписываются. Для 2F-C найден дефект исходного CHECK: PostgreSQL пропускает результат `UNKNOWN`, поэтому исходное равенство не запрещало `externalIdentityKey = NULL` при заполненных остальных полях. До применения fix локальная проверка 8 Orders показала `missing_identity_key=0` и `mismatched_identity_key=0`. Историческая миграция `20261228160000_add_source_order_import_identity` оставлена неизменной; добавлена forward migration `20270102180000_fix_order_external_identity_check`, которая явно требует `externalIdentityKey IS NOT NULL`. Она применена только к локальной БД; `prisma migrate status` показал schema up to date, а PostgreSQL подтвердил `convalidated=true` и явное условие `IS NOT NULL`.

Миграции 2E-B (`20261223120000_add_supplier_receipts_and_po_events`), 2E-C (`20261224120000_add_custom_authentication`), 2F-C (`20261228160000_add_source_order_import_identity`) и forward fix (`20270102180000_fix_order_external_identity_check`) применены/проверены только на локальной PostgreSQL `localhost:5734/buyer_cabinet`; **на Neon Preview или Production они не применялись**. Production по-прежнему содержит migrations 2A–2D; перед merge требуется безопасно подготовить изолированную Preview DB, а Production migration/deployment согласовывать отдельно.

### Подтверждённые проверки Production

| Проверка                          | Результат                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| Главная страница `/`              | Ранее подтверждён HTTP 200                                                         |
| `/api/health`                     | Ранее подтверждён HTTP 200; `status: ok`, `databaseConfigured: true`               |
| `/api/orders/853933`              | Ранее подтверждён HTTP 200; заявка получена из PostgreSQL                          |
| Позиции заявки №853933            | 10; подобрано 9 из 10                                                              |
| Сумма заявки                      | `13178600` копеек = 131 786 ₽                                                      |
| PDF `/materials/invoice-demo.pdf` | Ранее подтверждён HTTP 200, `application/pdf`                                      |
| `robots.txt` на новом домене      | HTTP 200; `/api/` запрещён к обходу                                                |
| `sitemap.xml` на новом домене     | HTTP 200; содержит основной URL нового домена                                      |
| Canonical / `og:url`              | Указывают на `https://buyer-cabinet-prisma-online.vercel.app`                      |
| OG image                          | HTTP 200, `image/png`, 595095 bytes                                                |
| Telegram social preview           | Пользователь подтвердил, что после обновления кэша карточка отображается корректно |
| Favicon                           | Корректно отображается в браузере; VK также показывает иконку                      |

Persistence recovery (23 декабря): пользователь подтвердил, что Production сайт снова работает после направления Vercel runtime и Prisma migrations на одну и ту же Neon Primary branch `main`. Прямой PrismaNeon smoke test на Primary подтвердил заявку №853933, payer, invoice и 10 items.

**Отдельная проблема Preview (24 декабря):** новый Vercel Preview deployment возвращает Prisma `P2022` при `prisma.order.findUnique()` для `Order` на `/api/orders/853933` (`ColumnNotFound`; точная колонка в Runtime Logs не раскрыта). Это указывает на несовпадение Prisma schema и Preview DB, но само по себе не доказывает, что причина — только миграция 2E-B. Исправление отложено до подготовки merge в `main`; Preview/Production env и Neon сейчас не менять.

Значения метаданных Production проверены через HTML главной страницы. В выводе PowerShell часть кириллицы отображалась в неверной кодировке терминала; это не является доказательством повреждения HTML. Ответ содержит UTF-8 metadata.

### SEO и social preview — выполнено

Добавлены и опубликованы:

- `app/layout.tsx` — title, description, keywords, canonical, robots/googlebot, Open Graph и Twitter Cards;
- `app/icon.svg` — векторная иконка;
- `app/favicon.ico` — favicon;
- `app/apple-icon.png` — Apple touch icon;
- `app/robots.ts` — разрешён обход публичных страниц, закрыт `/api/`;
- `app/sitemap.ts` — sitemap публичной главной страницы;
- `public/og/buyer-cabinet.png` — OG image 1200×630, 595095 bytes.

Production-домен в `app/layout.tsx`, `app/robots.ts` и `app/sitemap.ts` синхронизирован:

`https://buyer-cabinet-prisma-online.vercel.app`

Последнее исправление домена было выполнено в коммите `726685f fix(seo): use production domain for metadata`, затем опубликовано в `main`. Production-проверки подтвердили новый canonical и ссылки `og:image` / `twitter:image`.

**Важно:** не возвращать `buyer-cabinet-five.vercel.app` в metadata, sitemap или robots, если только основной домен явно не изменится снова.

## 2. Требования тестового задания и текущая функциональность

Кабинет демонстрирует учебную заявку №853933:

- 10 товарных позиций;
- 9 подобраны, 1 ожидает подбора;
- сумма учитывает только 9 подобранных позиций: 131 786 ₽;
- отображаются исходное наименование клиента и предложение поставщика;
- количество, единица измерения, цена, сумма и срок отгрузки (если известен);
- учебный счёт PDF доступен для скачивания и явно помечен как документ, не предназначенный для реальной оплаты;
- статусы обработки заявки и оплаты независимы;
- демонстрационные переключатели меняют состояние только в текущем интерфейсе, не сохраняют изменения в БД и не отправляют данные компании;
- публичное демо открывается без авторизации.

### Публичный Procurement Workspace — demo

В UI реализован интерактивный демонстрационный раздел закупок:

- несколько предложений для одной исходной позиции;
- сравнение цены, наличия, минимальной партии, срока и срока действия предложения;
- выбор предложений и распределение количества одной позиции между несколькими поставщиками;
- контроль минимальной партии, доступного остатка и непревышения исходного количества;
- запрос альтернативы и демонстрационный режим менеджера для добавления учебных предложений, включая позиции, изначально ожидавшие подбора;
- пересчёт стоимости выбранного количества;
- группировка черновиков заказов по поставщикам;
- CSV export для созданных в текущей сессии черновиков, а не для статического набора данных;
- защита CSV от formula injection и UTF-8 BOM для совместимости с Excel;
- после создания черновиков UI показывает сводку и прокручивает пользователя к ним.

**Ограничения обязательны для понимания:** закупочные предложения, распределения, запросы альтернатив и черновики заказов пока существуют только в React state. Они не сохраняются после перезагрузки и не записываются в PostgreSQL. Менеджерский переключатель не является реальной ролью или авторизацией. Дополнительные поставщики, предложения, цены, остатки и сроки — учебные данные. Для исходных строк, где поставщик не указан, UI прямо сообщает, что поставщик неизвестен.

Платёжная карточка и PDF остаются учебными. Реальное оформление закупок требует аутентификации, разграничения организаций, серверной валидации, аудита, версионирования коммерческих условий и транзакционного создания заказов поставщикам.

### Persistent Procurement Workspace — этап 2F-A

Отдельная страница `/procurement` реализована для аутентифицированных участников организации. Она использует PostgreSQL через protected API 2E-D: показывает non-demo source Orders, последний статус закупочного цикла, поставщиков, предложения/редакции, allocations и заказы поставщикам. Создание цикла выполняется сервером из существующего Order и его OrderItems; клиент не задаёт snapshot-поля. Повторный цикл после COMPLETED/CANCELLED требует явного `confirmRepeat: true` на сервере и подтверждения пользователя в UI. Этап 2F-A прошёл полный CI 205/205 и опубликован коммитом `cb24ca5`.

2F-C добавил ручной канал CSV/XLSX в authenticated workspace: шаблон, preview/validation и подтверждаемый импорт в active Organization. UI smoke test подтверждён 2 января 2027 г. на тестовом заказе `BC-TEST-ORDER-001` с двумя позициями; идентичный XLSX replay был пропущен без создания дубликата. В 2F-D на том же local-only тестовом потоке отдельно проверены cycle, offers, allocations, PO, receipt и discrepancy. Учебный Order №853933 и training fixtures исключены из коммерческого импорта.

## 3. Стек и архитектура

- Next.js 16.5.1, App Router, React 19.3.1, TypeScript 5.9.3.
- Bun; `package.json` фиксирует `packageManager: bun@1.3.14`.
- FSD-структура: `src/_pages`, `src/widgets`, `src/features`, `src/entities`, `src/shared`; `app/` содержит Next routes/layout/API.
- Tailwind CSS 4.1.18, собственные UI-компоненты, lucide-react 0.468.0.
- TanStack Query 5.90.11.
- `read-excel-file` 9.3.32 — чтение XLSX в браузере для CSV/XLSX import MVP; зависимость и lockfile обновлены в 2F-C.
- PostgreSQL 18 Alpine локально; Neon PostgreSQL в Production.
- Prisma ORM 7.10.1, `@prisma/adapter-pg` для локального PostgreSQL и `@prisma/adapter-neon` для Neon.
- Vitest 4.0.15; Playwright 1.60.0.
- GitHub Actions CI; Vercel deployment.
- `next-env.d.ts` — генерируемый Next.js файл, исключён из Git (`/next-env.d.ts` в `.gitignore`); `typecheck` запускает `next typegen && tsc --noEmit`.

### Основные файлы

- `app/` — Next App Router, страницы и API Route Handlers.
- `app/api/health/route.ts` — health endpoint.
- `app/api/orders/[number]/route.ts` — API получения заявки.
- `src/entities/order/api/get-order.ts` — загрузка заявки; при настроенном `DATABASE_URL` работает с Prisma, при `USE_DEMO_DATA=true` или отсутствии DB URL использует demo fixture.
- `src/entities/order/model/demo-order.json` — источник демонстрационных данных.
- `src/entities/order/model/types.ts` — frontend-типы заказа; API сохраняет числовой `OrderItem.id` для UI и передаёт UUID БД отдельно как `databaseId`.
- `src/entities/procurement/model/types.ts` — текущие frontend-типы закупочного демо.
- `src/entities/procurement/model/demo-offers.ts` — генерация учебных предложений и training suppliers.
- `src/entities/procurement/api/generate-supplier-purchase-orders.ts` — server-only helper атомарной генерации заказов поставщикам, вызываемый защищённым route `/api/procurement/purchase-orders/generate`.
- `src/entities/procurement/model/export-draft.ts` — CSV export черновиков заказов поставщикам.
- `src/widgets/procurement-workspace/ui/procurement-workspace.tsx` — UI закупочного пространства.
- `src/shared/lib/db/prisma.ts` — singleton Prisma Client и выбор адаптера по hostname (`*.neon.tech` → Neon Adapter, иначе PostgreSQL Adapter).
- `prisma/schema.prisma` — модели БД; генератор `prisma-client`, output `src/shared/lib/db/generated`.
- `prisma7.config.ts` — конфигурация Prisma 7, schema, migrations, seed и datasource URL.
- `prisma/migrations/20261220165000_init/` — исходная миграция;
- `prisma/migrations/20261221183000_add_organizations_and_suppliers/` — Organization / Supplier;
- `prisma/migrations/20261221190000_add_procurement_requests/` — закупочные циклы;
- `prisma/migrations/20261221193000_add_supplier_offers_revisions_allocations/` — предложения, редакции и распределения;
- `prisma/migrations/20261221200000_add_supplier_purchase_orders/` — пакет 2D, модели SupplierPurchaseOrder и SupplierPurchaseOrderItem, функция генерации и ограничения; успешно применена локально.
- `prisma/migrations/20261221201000_fix_supplier_purchase_order_generation_ambiguity/` — forward fix для PL/pgSQL output variable `supplierId`; успешно применена локально.
- `prisma/migrations/20261223120000_add_supplier_receipts_and_po_events/` — этап 2E-B: receipts, receipt items, discrepancies, append-only purchase-order events и связанные SQL functions; проверена на локальной PostgreSQL, не применялась к Neon.
- `prisma/migrations/20261224120000_add_custom_authentication/` — миграция 2E-C: users, memberships, sessions, invitations, resets, login throttling и security audit; применена только к локальной PostgreSQL, не применялась к Neon / Production.
- `src/shared/lib/auth/` и `src/features/auth/` — собственные auth/session/policy services и account/login UI (без auth framework).
- `scripts/create-initial-owner.ts` — интерактивное создание первого OWNER только для явно подтверждённой БД.
- `docs/CUSTOM-AUTHENTICATION.md` — описание модели, безопасности, ограничений и локальной проверки 2E-C.
- `src/shared/lib/procurement/api.ts` — общие server-only security helpers для 2E-D: capability/session/membership revalidation, tenant-safe input parsing, audit и API error responses.
- `app/api/procurement/` — tenant-scoped protected API routes для suppliers, requests, offers/revisions, allocations, supplier purchase orders, receipts и discrepancies.
- `docs/PROCUREMENT-2E-D-API.md` — route matrix, capabilities, tenant isolation и security contract 2E-D.
- `src/features/persistent-procurement/` — typed API client and persistent Procurement Workspace UI; `purchase-order-receipts.tsx` implements 2F-B receipt/discrepancy controls; `order-import-panel.tsx` and `lib/order-import*.ts` implement 2F-C CSV/XLSX file preview/import MVP.
- `app/procurement/page.tsx` — force-dynamic protected workspace page; `/` remains the public demo.
- `app/api/procurement/orders/route.ts` — tenant-scoped list of non-demo source Orders.
- `docs/PROCUREMENT-2F-A-WORKSPACE.md` — scope, source-order boundary, role matrix and manual verification plan for 2F-A.
- `docs/PROCUREMENT-2F-B-RECEIPTS.md` — receipt/discrepancy lifecycle, partial-receipt reservations, roles and 2F-B verification.
- `docs/PROCUREMENT-2F-C-UPSTREAM-ORDER-IMPORT.md` — CSV/XLSX contract, file limits, server-side validation, tenant-scoped identity, idempotency and local migration/testing plan.
- `prisma/migrations/20270102180000_fix_order_external_identity_check/migration.sql` — forward fix: explicitly requires non-null `externalIdentityKey`; original 2F-C migration remains unchanged.
- `docs/examples/upstream-order-import-sample.csv` — пример тестового CSV с двумя позициями; XLSX-пара хранится в `tests/fixtures/upstream-order-import-sample.xlsx`.
- `prisma/seed.ts` — загрузка учебной заявки №853933.
- `prisma/seed-safety.ts` — защита seed от случайного запуска на Production/удалённой БД без подтверждения.
- `public/materials/invoice-demo.pdf` — учебный PDF-счёт.
- `public/og/buyer-cabinet.png` — OG image.
- `tests/unit/`, `tests/integration/`, `tests/e2e/` — автоматические тесты.
- `.github/workflows/ci.yml` — CI workflow.

## 4. Prisma, текущая схема БД и идентификаторы

Текущая Prisma-схема включает модели:

- `Organization` и `Supplier` — организационная основа и справочник реальных поставщиков;
- `Order`, `Payer`, `Invoice`, `OrderItem` — исходная заявка и связанные документы; `Order.externalSource`, `Order.externalId`, `Order.externalPayloadHash` и `Order.externalIdentityKey` являются nullable identity-полями для 2F-C CSV/XLSX imports; `Order.sourceOrderDate` хранит необязательную исходную дату отдельно от даты импорта; existing/demo records не backfill-ятся;
- `ProcurementRequest`, `ProcurementRequestItem` — постоянный закупочный цикл и снимки запрошенных позиций;
- `SupplierOffer`, `OfferRevision` — предложение реального поставщика и неизменяемые версии коммерческих условий;
- `ProcurementAllocation` — выбранное количество из конкретной версии предложения для конкретной закупочной позиции;
- `SupplierPurchaseOrder` и `SupplierPurchaseOrderItem` — постоянный заказ поставщику и неизменяемые снимки его строк (пакет 2D);
- `SupplierReceipt` и `SupplierReceiptItem` — документы поступления и снимки принятых / отклонённых количеств (пакет 2E-B);
- `SupplierDiscrepancy` — фиксация расхождений по поступлению;
- `SupplierPurchaseOrderEvent` — append-only журнал событий жизненного цикла заказа поставщику;
- `User`, `OrganizationMembership`, `AuthSession`, `OrganizationInvitation`, `PasswordResetToken`, `AuthLoginThrottle`, `SecurityAuditEvent` — модели собственной аутентификации 2E-C; миграция применена к локальной PostgreSQL. На Neon / Production эти модели не развёрнуты.

Основные enum включают `PaymentStatus`, `ProcessingStatus`, `ItemStatus`, `ProcurementRequestStatus`, `SupplierOfferStatus`, `OfferCompatibility`, `SupplierPurchaseOrderStatus` и enums этапа receipts / discrepancies из `prisma/schema.prisma`.

### Идентификаторы исходных позиций

Проблема потери UUID исправлена в первом persistence-пакете:

- `OrderItem.id` в PostgreSQL — UUID и постоянный идентификатор строки;
- `OrderItem.position` — номер позиции в пределах исходной заявки;
- API `OrderItem.databaseId` передаёт `record.id`;
- API `OrderItem.id` по-прежнему содержит числовой `position`, чтобы не ломать существующий UI;
- в статическом demo fixture `databaseId: null`, потому что fixture не является строкой PostgreSQL.

Не использовать `position` или числовой frontend `id` как внешний ключ в новых persistent-моделях.

### Organization и Supplier

Миграция `20261221183000_add_organizations_and_suppliers` добавила:

- `Organization` как tenant root;
- `Supplier`, привязанный к одной организации;
- обязательный `Order.organizationId`;
- составные уникальные ключи `Order(id, organizationId)` и `Supplier(id, organizationId)` для будущих tenant-scoped FK.

Миграция безопасно назначила демонстрационную организацию только известной учебной заявке №853933. Если остались другие старые заказы без понятной организации, она останавливается, не назначая им demo tenant автоматически.

### ProcurementRequest и ProcurementRequestItem

Миграция `20261221190000_add_procurement_requests` добавляет постоянные закупочные циклы:

- `ProcurementRequest` принадлежит исходному `Order` и той же `Organization`;
- `cycleNumber` начинается с 1; уникальность `(organizationId, orderId, cycleNumber)` позволяет несколько последовательных циклов, но не два цикла с одним номером для одного заказа;
- `ProcurementRequestStatus`: `DRAFT`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`;
- `ProcurementRequestItem` сохраняет исходный UUID `OrderItem`, номер позиции, наименование, количество и единицу измерения на момент создания цикла;
- составные FK проверяют tenant принадлежность, принадлежность строки исходному заказу и связь с правильным закупочным циклом;
- DB CHECK constraints запрещают нулевой/отрицательный номер цикла, номер позиции и запрошенное количество;
- один source `OrderItem` может встретиться не более одного раза в одном procurement cycle;
- `ON DELETE RESTRICT` не позволяет удалить исходный Order/OrderItem, пока на него ссылается закупочная история.

Миграция создаёт начальный цикл №1 и snapshots только для известной учебной заявки №853933 и демонстрационной организации. Другие заказы автоматически не переводятся в закупку. `prisma/seed.ts` идемпотентно поддерживает этот учебный цикл и его позиции; поставщики и предложения из training fixtures не записываются в БД.

### SupplierOffer, OfferRevision и ProcurementAllocation

Миграция `20261221193000_add_supplier_offers_revisions_allocations` добавляет постоянные коммерческие предложения и выбранные распределения:

- `SupplierOffer` принадлежит одной `Organization`, одной `ProcurementRequestItem` и одному реальному `Supplier`; составные FK и отдельные tenant columns/checks не позволяют связать сущности разных организаций;
- статус предложения: `ACTIVE` или `WITHDRAWN`; identity-поля предложения нельзя переносить на другую организацию, закупочную позицию или организацию-поставщика;
- `OfferRevision` хранит неизменяемый snapshot коммерческих условий: наименование товара, SKU, цену в копейках, доступный остаток, минимальную партию, срок отгрузки, срок действия в днях, compatibility и рекомендацию;
- номера редакций последовательные и уникальные в рамках `SupplierOffer`; новая редакция добавляется INSERT, старые версии нельзя UPDATE/DELETE;
- `ProcurementAllocation` ссылается на конкретные `SupplierOffer` и `OfferRevision`, поэтому последующее изменение цены создаёт новую редакцию и не меняет исторически выбранную цену;
- уникальность `(organizationId, procurementRequestItemId, supplierOfferId)` запрещает дублировать одно предложение в распределении одной позиции;
- PostgreSQL trigger сериализует изменения распределений блокировкой строки `ProcurementRequestItem` и проверяет общую потребность, остаток поставщика, минимальную партию, срок действия редакции и открытый статус закупочного цикла;
- предложение с существующим распределением нельзя отозвать, пока распределение не удалено; withdrawn offer нельзя реактивировать — для нового предложения создаётся новая запись;
- snapshot-поля `ProcurementRequestItem` защищены от изменения; изменённая потребность должна оформляться новым закупочным циклом. Повторный demo seed с неизменившимся fixture остаётся идемпотентным; если значения snapshot изменились, seed завершится ошибкой вместо переписывания истории.

Миграция 2C не создаёт Supplier / SupplierOffer / OfferRevision / ProcurementAllocation из `demo-offers.ts` и не импортирует training fixtures в коммерческие таблицы.

### SupplierPurchaseOrder и SupplierPurchaseOrderItem — пакет 2D

Пакет 2D реализует постоянные заказы поставщикам и атомарную SQL-функцию `generate_supplier_purchase_orders(organizationId, procurementRequestId)`:

- один заказ создаётся на пару `Organization + ProcurementRequest + Supplier`; составной unique key и блокировка строки `ProcurementRequest FOR UPDATE` защищают от дублей и параллельной генерации;
- генерация разрешена только для открытого закупочного цикла, в котором каждая позиция полностью распределена;
- в заказ попадают только активные предложения с `OfferRevision.compatibility = CONFIRMED`, неистёкшим сроком действия и действующими ограничениями минимума/остатка;
- каждый `SupplierPurchaseOrderItem` связан с точным `ProcurementAllocation` и копирует исходный UUID позиции, наименование клиента, наименование товара из `OfferRevision`, SKU, количество, единицу, цену, сумму, срок поставки и номер/дату редакции предложения; снимок поставщика хранится в шапке заказа;
- составные relation scalar keys для организации продублированы отдельными колонками (`requestOrganizationId`, `allocationOrganizationId`, `requestItemOrganizationId`, `offerRevisionOrganizationId`); SQL CHECK constraints подтверждают равенство базовому `organizationId`, не позволяя Prisma relations повторно использовать один scalar в нескольких связях;
- шапка заказа сохраняет снимок реквизитов поставщика и валюты исходного заказа; сумма хранится в BIGINT копеек, строки также имеют BIGINT сумму; server-only helper возвращает `totalKopecks` десятичной строкой, чтобы не ломать JSON сериализацию больших чисел;
- номер `PO-YYYYMMDD-NNNNNNNN` выдаётся последовательностью PostgreSQL; пропуски номеров допустимы;
- заказ и его строки защищены от удаления и изменения коммерческих снимков; статус заказа проходит только допустимые переходы;
- отложенные constraint triggers проверяют, что каждая шапка содержит строки, а сумма строк совпадает с `totalKopecks`; дополнительная проверка срабатывает и при вставке строки, а не только при создании/изменении шапки;
- `ProcurementRequest` может перейти в `COMPLETED`, только если все позиции полностью распределены и каждое распределение включено ровно в один заказ поставщику;
- повторный вызов генерации для уже завершённого цикла возвращает существующие заказы без создания новых;
- миграция не импортирует демо-предложения и не создаёт заказы из `demo-offers.ts`.

В составе этапа 2D добавлены Prisma-модели, SQL migrations, migration-contract tests, PostgreSQL integration tests и server-only helper; обе миграции применены к локальной БД и Neon Production в составе ранних persistence-пакетов. Этап 2E-C добавил server-side auth context, а 2E-D добавляет защищённые procurement API routes. Local PostgreSQL route tests включаются только при точном совпадении host, port и database `localhost/127.0.0.1:5734/buyer_cabinet`; к Neon/Production они не подключаются.

### Supplier Receipts и Purchase Order Events — пакет 2E-B

Этап 2E-B добавляет:

- `SupplierReceipt` и `SupplierReceiptItem` с tenant-safe composite relations и snapshot-данными;
- идемпотентное создание receipt, однократную публикацию (post) и явную отмену draft через SQL functions;
- контроль ожидаемого, полученного, принятого и отклонённого количества;
- `SupplierDiscrepancy` для фиксации и разрешения расхождений;
- `SupplierPurchaseOrderEvent` как append-only журнал жизненного цикла заказа поставщику;
- вычисление fulfillment по совокупным posted receipts; protected receipt API routes реализованы и проверены в 2E-D, UI receipts/discrepancies подключён к persistent workspace в 2F-B.

PostgreSQL integration tests для receipts и PO generation проходят локально. SQL review подтвердил, что migration создаёт по одному baseline `CREATED` event для ранее существовавших заказов поставщикам (`baseline=true`, `historyBeforeMigrationAvailable=false`); коммерческие snapshots PO не изменяются. Важное правило: функция posting вычисляет PO fulfillment по сумме `receivedQuantity` из POSTED receipts, а не по `acceptedQuantity`; полностью полученный, но частично повреждённый заказ может иметь статус `FULFILLED` при наличии discrepancy. Бизнес-смысл этого статуса требуется подтвердить перед Production release.

В `vitest.config.ts` отключён параллельный запуск test files, чтобы исключить deadlock в общей cleanup-инфраструктуре; concurrency-сценарии внутри PO generation suite по-прежнему проверяют независимые PostgreSQL sessions. Для очистки изолированных тестовых fixtures append-only trigger временно отключается только внутри локальной test cleanup transaction; runtime-ограничение неизменяемости событий сохраняется.

### Что ещё не подключено к пользовательскому потоку

Защищённые persistent API для suppliers, закупочных циклов, offers/revisions, allocations, supplier purchase orders, receipts и discrepancies реализованы в 2E-D. Authenticated workspace `/procurement` завершено в 2F-A/2F-B: подключены коммерческие данные, PO lifecycle, receipts/discrepancies, fulfillment и event history. 2F-C добавил ручной CSV/XLSX import MVP; его UI smoke test подтверждён на `BC-TEST-ORDER-001`, а 2F-D подтвердил полный локальный flow через PO, receipt и discrepancy. Последний полный локальный CI после forward migration — 237/237. Публичная `/` по-прежнему использует React state и training fixtures. Автоматический ERP connector и последующая синхронизация пока не входят в объём.

### Prisma 7 configuration

`prisma7.config.ts` загружает локальный `.env` через `dotenv/config`. URL для миграций читается из `DATABASE_URL_UNPOOLED`. Runtime Prisma Client получает `DATABASE_URL` и создаёт `PrismaNeon`, если hostname заканчивается на `.neon.tech`, иначе `PrismaPg`.

В `schema.prisma` datasource содержит только `provider = "postgresql"`; URL вынесен в `prisma7.config.ts`. Генерируемый клиент импортируется из `src/shared/lib/db/generated`.

## 5. Локальная разработка

Рабочая папка Windows:

`C:\Users\sumi4ka\Desktop\projects\cabinet`

Локальная PostgreSQL:

- Docker image: `postgres:18-alpine`;
- container: `buyer-cabinet-db`;
- host bind: `127.0.0.1:5734` → container `5432`;
- Docker volume: `buyer_cabinet_pg`;
- `POSTGRES_PORT=5734`.

Локальные `DATABASE_URL` и `DATABASE_URL_UNPOOLED` должны указывать на `localhost:5734`.

Основные команды:

```powershell
bun install
bun run db:generate
bun run db:migrate
bun run db:seed
bun run dev
bun run ci
```

`bun run ci` выполняет генерацию Prisma Client, TypeScript, ESLint, unit, integration, E2E и production build.

**Не использовать `docker compose down -v`** без отдельной необходимости: команда удаляет именованный volume и локальные данные.

## 6. Тесты и CI

Последний подтверждённый пользователем полный локальный `bun run ci` — **2 января 2027 г., после применения forward migration `20270102180000_fix_order_external_identity_check`**. Результат: **237/237** (172 unit + 49 integration + 16 E2E). Предыдущий CI 2F-C до forward fix составлял 236/236; более ранние этапы 2F-B — 211/211, 2E-B — 139/139, 2E-D — 192/192 и 2F-A — 205/205 сохранены как исторические контрольные точки.

| Проверка                        |      Результат |
| ------------------------------- | -------------: |
| Unit                            |     172 passed |
| Integration                     |      49 passed |
| Playwright E2E                  |      16 passed |
| Всего автоматизированных тестов | **237 passed** |
| Prisma generate                 |           PASS |
| TypeScript (`next typegen && tsc --noEmit`) | PASS |
| ESLint (`--max-warnings=0`)     |           PASS |
| Next.js production build        |           PASS |

Полный `bun run ci` выполнил Prisma generate, route type generation + TypeScript, ESLint, 22 unit test files, 9 integration test files, 16 Playwright E2E tests и Next.js production build — всё PASS. Integration suite использовала только локальную PostgreSQL `localhost:5734`; перед migration deploy `DATABASE_URL` и `DATABASE_URL_UNPOOLED` были независимо проверены и оба указывали на `localhost:5734/buyer_cabinet`. В локальной БД применены 10 миграций, `prisma migrate status` сообщил `Database schema is up to date!`. Проверка `pg_constraint` подтвердила `Order_external_identity_pair_check`, `convalidated=true` и явное `externalIdentityKey IS NOT NULL`. До изменения constraint диагностированы 8 Orders: 0 missing identity keys и 0 mismatched keys. Все migrations 2E-B, 2E-C, 2F-C и forward fix применялись только локально; Neon / Preview / Production не использовались.

В integration suite тест `GET /api/health > returns 503 when PostgreSQL cannot be reached` намеренно пишет `Database readiness check failed Error` в stderr. Это ожидаемый вывод теста, сам тест проходит успешно. Ручная UI-проверка CSV/XLSX и полный 2F-D procurement/receipt/discrepancy flow также подтверждены; детали приведены в разделе 1.

Миграции 2A–2D применены к локальной PostgreSQL `localhost:5734` и к Neon Production Primary (`main`). Production migration history по последней подтверждённой проверке остаётся на baseline 2A–2D: 6 migration rows (initial + пять persistence migrations); данные заявки №853933 и 10 позиций подтверждены. Ни одна миграция 2E-B и последующих этапов не применялась к Neon Preview или Production.

Интеграционный тест `GET /api/health > returns 503 when PostgreSQL cannot be reached` намеренно пишет `Database readiness check failed Error` в stderr. Это ожидаемый вывод теста, сам тест проходит успешно.

Локальный Next.js production build после 2F-C включал auth routes (`/login`, `/account`, invitation/password-reset pages и `/api/auth/*`), защищённые procurement API routes, а также новые `/api/procurement/orders/import`, `/api/procurement/orders/import/preview` и `/api/procurement/orders/import/template`, `/procurement`, `/`, `/api/health`, `/api/orders/[number]` и static metadata/assets routes. Точный route inventory поддерживается в `docs/PROCUREMENT-2E-D-API.md`; build завершился успешно.

Recovery 2D включал исправление Prisma compound unique, переименование конфликтовавшего deferred constraint trigger, синхронизацию имени индекса и отдельную forward migration для устранения неоднозначности PL/pgSQL output-поля `supplierId`. Финальное подтверждение 2D: deploy обеих migrations успешен, PO generation integration tests 4/4, полный CI 112/112 до добавления 2E-A. После 2E-A пользователь подтвердил полный CI 120/120. Детали сохранены в `docs/RECOVERY-2D-MIGRATION.md`.

## 7. Git и текущее состояние веток

Основной remote называется **`cabinet`**; команды push/pull выполнять через `cabinet`, не менять без необходимости на `origin`.

- Основная ветка: `main`; upstream: `cabinet/main`.
- Production branch Vercel: `main`.
- Последний подтверждённый `cabinet/main` после merge PR #6: `eee9992` (`Merge pull request #6 from azheevA/feat/procurement-persistence`).
- Текущая рабочая ветка: **`feat/procurement-persistence`**.
- Ветка создана от актуальной локальной `main` после `git fetch cabinet` и `git pull --ff-only cabinet main`.
- При создании `feat/procurement-persistence` `git status -sb` показал чистую рабочую директорию.
- Последний подтверждённый опубликованный feature commit: `f6f1e1d` (`Add upstream order CSV and XLSX import`) в `cabinet/feat/procurement-persistence`; перед ним опубликованы этапы 2F-B (`56eda6e`), 2F-A (`cb24ca5`) и промежуточный technical commit `88ae791`.
- После `f6f1e1d` локально добавлен follow-up для целостности 2F-C: migration `20270102180000_fix_order_external_identity_check` и regression assertion в `tests/unit/upstream-order-import-migration.test.ts`. Forward migration применена только к local DB; полный CI после неё прошёл 237/237. Эти follow-up изменения ещё не подтверждены как commit/push; перед любыми Git operations обязательно повторно проверить фактический `git status --short`, `git diff` и `git log`.
- По последней проверке remote graph: `cabinet/main` на `eee9992`; `git rev-list --left-right --count cabinet/main...HEAD` показывал `2 9`, common base — `7ae0fd1`. Два main-only commit — merge commits `6904122` и `eee9992`; их tree совпадает со tree второго parent, то есть merge commits не добавляют отдельного содержимого. Это наблюдение не заменяет свежий `git fetch cabinet` и повторное сравнение непосредственно перед PR. Не делать merge/rebase автоматически.
- Файл `cabinet.zip` был вынесен из корня проекта в родительский каталог (`..\cabinet.zip`); не добавлять архив в Git.

Полезные недавние коммиты:

- `630ff13` — `feat: harden buyer cabinet and expand test coverage`;
- `23bac84` — `feat: expand procurement workspace and draft exports`;
- `726685f` — `fix(seo): use production domain for metadata`.

PR с Procurement Workspace и SEO были объединены в `main`. При продолжении проверить фактический `git status`, `git log` и upstream, прежде чем создавать коммиты или применять stash.

## 8. Vercel и Neon

### Vercel

- Team/scope: `azheevas-projects`.
- Project: `buyer-cabinet`.
- Repository: `azheevA/cabinet`.
- Production branch: `main`.
- Framework Preset: `Next.js`.
- Root Directory: `./`.
- Install: Bun; предпочтительно `bun install --frozen-lockfile`, если Override включён и lockfile синхронизирован.
- Build: `bun run build` (проектный script генерирует Prisma Client, затем запускает `next build`).
- Node.js Version: `24.x`.
- **Production domain: `buyer-cabinet-prisma-online.vercel.app`.**

Vercel CLI local link создан; `.vercel/` и `.env.local` должны быть в `.gitignore`. `.env.local` содержит Vercel OIDC token — никогда не выводить, не коммитить и не отправлять.

### Отложенная задача: выравнивание Preview DB перед merge

**Статус:** отложено до подготовки merge `feat/procurement-persistence` → `main`. До этого момента не менять Preview / Production environment variables и не запускать удалённые миграции.

24 декабря 2026 г. Preview deployment вернул Prisma `P2022` (`ColumnNotFound`) на `GET /api/orders/853933` в `prisma.order.findUnique()` для модели `Order`. Runtime Logs не раскрывают имя отсутствующей колонки. Это признак несовпадения Prisma schema и базы Preview; недостаточно данных, чтобы утверждать, что виновата только новая миграция 2E-B. Ошибка возникла до добавления 2F-C migration (28 декабря), поэтому нельзя автоматически связывать её с import identity migration или последующим forward fix. Пользователь сообщил, что Preview `DATABASE_URL` и `DATABASE_URL_UNPOOLED` содержат прежние рабочие значения, но их endpoint / branch pairing не подтверждён. Секреты и полные connection strings не запрашивать.

Перед merge выполнить отдельную Preview-подготовку:

1. Создать изолированную Neon Preview branch от актуальной Production baseline `main` / Primary; не использовать Production branch как цель тестового деплоя.
2. Настроить Preview `DATABASE_URL` (pooled) и `DATABASE_URL_UNPOOLED` (direct) на одну и ту же новую Preview branch; Production variables не менять.
3. Проверить соответствие endpoint/branch для обеих переменных без раскрытия credentials и убедиться, что ни одна Preview variable не указывает на Production.
4. Сверить `_prisma_migrations` и фактическую схему Preview с кодом feature branch; после прохождения локальных проверок применить в правильном порядке все необходимые pending migrations только к изолированной Preview DB: `20261223120000_add_supplier_receipts_and_po_events`, `20261224120000_add_custom_authentication`, `20261228160000_add_source_order_import_identity` и `20270102180000_fix_order_external_identity_check`. Этапы 2E-D, 2F-A и 2F-B не добавляли schema migrations.
5. Сделать новый Preview deployment и smoke-test `/api/health` и `/api/orders/853933`; проверить отсутствие P2022.
6. Production migration/deployment планировать отдельно после review, backup/rehearsal и явного согласования.

Не запускать `bun run db:deploy` до явной проверки, что `DATABASE_URL_UNPOOLED` указывает именно на изолированную локальную или Preview БД. Не применять Preview migration к Production автоматически.

### Neon

- Neon project/card: `buyer-cabinet-prod`.
- Database: `neondb`.
- Region: `eu-central-1`.
- Neon integration подключена к Vercel project `buyer-cabinet`.
- Vercel env list ранее показывал `DATABASE_URL` и `DATABASE_URL_UNPOOLED` в Preview и Production; фактические values скрыты как Secret.

**Никогда не запрашивать и не публиковать реальные connection strings, пароли, Vercel OIDC tokens или содержимое `.env` / `.env.local`.** Для диагностик достаточно имён переменных и hostname без credentials.

### Production DB — подтверждённое состояние на 23 декабря 2026

- Neon Production branch: `main` с пометкой Primary.
- Production Direct endpoint ID: `ep-hidden-haze-bhkl3cmk`; Pooled endpoint использует тот же ID с суффиксом `-pooler`.
- Database: `neondb`; role: `neondb_owner`. Пароли и полные connection strings в handoff не сохранять.
- Миграции 2A–2D применены пользователем к этой Primary: 6 migration rows, все `finished_at IS NOT NULL`, `rolled_back_at IS NULL`.
- Проверка данных: Organization=1, Supplier=0, Order=1, ProcurementRequest=1, ProcurementRequestItem=10; заявка №853933 имеет 10 OrderItem и валидный organizationId.
- Generated project Prisma Client + PrismaNeon успешно выполнил findUnique с payer, invoice и items на Production Primary.
- Пользователь подтвердил восстановление Vercel Production после исправления runtime DATABASE_URL (pooled) и migration DATABASE_URL_UNPOOLED (direct) на matching endpoint `ep-hidden-haze`.
- Neon `migration-rehearsal` использовался как rehearsal branch. Резервная branch `backup-before-prod-migrations-20261221` была создана перед изменением Primary.
- Endpoint `ep-restless-cherry` ранее был ошибочно принят за Primary; не использовать его для будущих production команд. Настоящая Primary — `ep-hidden-haze`.

Текущий seed защищён `prisma/seed-safety.ts`; он блокирует Production/Vercel и удалённые БД без точного подтверждения, а демоданные синхронизирует транзакционно через upsert. Не запускать seed против Production.

## 9. Production smoke tests

Использовать новый Production domain:

```powershell
$base = "https://buyer-cabinet-prisma-online.vercel.app"

curl.exe -sS -o NUL -w "HOME HTTP: %{http_code}`n" $base
Invoke-RestMethod "$base/api/health" | ConvertTo-Json -Depth 5
$order = Invoke-RestMethod "$base/api/orders/853933"
$order | Select-Object number, paymentStatus, processingStatus, processedCount, totalCount, totalKopecks | Format-List
"Items count: $($order.items.Count)"
$pdf = Invoke-WebRequest "$base/materials/invoice-demo.pdf" -Method Head -UseBasicParsing
"PDF HTTP: $($pdf.StatusCode)"
"PDF Content-Type: $($pdf.Headers['Content-Type'])"
```

Проверка SEO:

```powershell
$domain = "https://buyer-cabinet-prisma-online.vercel.app"
curl.exe -sS "$domain/robots.txt"
curl.exe -sS "$domain/sitemap.xml"
curl.exe -sS -o NUL -w "OG HTTP: %{http_code} | %{content_type} | %{size_download} bytes`n" "$domain/og/buyer-cabinet.png"
```

Последние фактические SEO-результаты:

- `robots.txt`: HTTP 200; `Allow: /`, `Disallow: /api/`, sitemap указывает на новый домен;
- `sitemap.xml`: HTTP 200; содержит URL нового Production;
- HTML главной страницы: `canonical`, `og:url`, `og:image`, `twitter:image` указывают на новый Production domain;
- OG image: HTTP 200, `image/png`, 595095 bytes;
- пользователь подтвердил успешное отображение обновлённой карточки в Telegram.

## 10. Архитектурный аудит и состояние procurement persistence

### Уже реализовано

1. DB UUID исходного `OrderItem` передаётся в API как `databaseId`, не меняя числовой UI `id` / `position`.
2. В Prisma добавлены `Organization` и `Supplier`; существующие `Order` привязаны к организации.
3. В Prisma добавлены `ProcurementRequest` и `ProcurementRequestItem` с составными FK и защитой source-order consistency.
4. Для известной учебной заявки №853933 предусмотрен начальный закупочный цикл №1 и 10 snapshot-позиций.
5. В Prisma добавлены `SupplierOffer`, `OfferRevision` и `ProcurementAllocation` с tenant-scoped FK, immutable revisions и транзакционно-безопасной проверкой лимитов allocation на уровне PostgreSQL triggers.
6. Seed идемпотентно поддерживает только демонстрационную организацию, исходную заявку и её цикл №1. Он не создаёт фиктивные Supplier / SupplierOffer records.
7. Этап 2E-B завершён локально и опубликован: `SupplierReceipt`, `SupplierReceiptItem`, `SupplierDiscrepancy`, `SupplierPurchaseOrderEvent`, append-only event triggers, receipt idempotency / posting / voiding SQL functions и fulfillment derivation. Полный локальный CI — 139/139; commit `0d0e46d`.

### Этап 2E-C — собственная аутентификация и авторизация

Реализована собственная password authentication и tenant-aware authorization без Better Auth, Auth.js или другой auth framework. Добавлены Prisma-модели `User`, `OrganizationMembership`, `AuthSession`, `OrganizationInvitation`, `PasswordResetToken`, `AuthLoginThrottle`, `SecurityAuditEvent`; собственные scrypt password hashes, opaque DB-backed sessions, invite-only onboarding, роли/capabilities, CSRF/Origin checks, DB-backed login throttling, security audit, account UI и initial-owner CLI. Миграция `20261224120000_add_custom_authentication` применена только к локальной PostgreSQL. Первый локальный OWNER создан успешно. Существующее чтение `/api/orders/[number]` ограничено активной организацией; публичным остаётся только read-only demo order №853933.

Пользователь подтвердил полный локальный `bun run ci` после membership-fix: 127 unit + 31 integration + 15 E2E = **173/173**; Prisma generate, TypeScript, ESLint и Next.js production build — PASS. Ручной тест также подтвердил: suspension отзывает прежнюю сессию; повторный вход suspended-only user отклоняется с общим сообщением invalid credentials; `/api/auth/session` возвращает `authenticated: false`. Коммит `b588289` (`Add custom authentication and authorization`) опубликован в `cabinet/feat/procurement-persistence`; рабочая ветка была подтверждена чистой и синхронизированной.

Ограничения первой версии: нет email verification, SMTP/email sender, self-service email recovery, MFA или OAuth/SSO. Приглашения и reset links передаются вручную по защищённому каналу; регистрация только по приглашению. Подробности и порядок проверки — `docs/CUSTOM-AUTHENTICATION.md`.

### Этап 2E-D — protected procurement API (завершён и опубликован; CI подтверждён)

Добавлены защищённые Node.js API routes для suppliers, procurement requests, offers/revisions, allocations, supplier purchase orders/status/events, receipts/items/post/void и discrepancies.

Реализовано:

- обязательная server-side authentication и capability authorization;
- tenant isolation на основании active membership из проверенной серверной сессии;
- запрет подмены organizationId, userId и actor через request body;
- повторная проверка session, user, membership и role внутри write transactions;
- синхронизация мутаций с suspension, role changes, logout и organization switch;
- защита demo organization от коммерческих записей;
- CSRF Origin validation;
- audit actor binding к authenticated user;
- обработка IDOR и database conflicts без раскрытия внутренних ошибок;
- блокировки конкурентных операций.

Добавлены unit и PostgreSQL integration tests для capability matrix, tenant isolation, cross-tenant IDOR, BUYER write denial, revoked sessions и unauthenticated access.

Пользователь подтвердил полный локальный `bun run ci` после всех изменений, включая проверку соответствия activeOrganizationId и activeMembership.organizationId:

- Prisma generate — PASS;
- TypeScript — PASS;
- ESLint — PASS;
- Unit — 140/140;
- Integration — 37/37;
- E2E — 15/15;
- Next.js production build — PASS.

Итого: **192/192 теста**.

Prisma schema не менялась, новые migrations отсутствуют, `db:deploy` не требуется. Neon, Preview и Production не затрагивались.

Изменения 2E-D опубликованы commit `d2b365d`; 2F-A — `cb24ca5`; 2F-B — `56eda6e`. Между 2F-A и 2F-B добавлен технический commit `88ae791` для игнорирования сгенерированного Next.js `next-env.d.ts`.

### Этап 2F-A — persistent Procurement Workspace (завершён и опубликован)

Добавлена отдельная force-dynamic страница `/procurement`, защищённая активной server session и capability `view_procurement`. Публичная `/` и `ProcurementWorkspace` на React state остаются demo и не меняются.

Добавлены `GET /api/procurement/orders` (только non-demo Orders текущей Organization) и `POST /api/procurement/requests` (создание цикла из tenant-owned Order с серверным snapshot всех OrderItems). Новая capability `create_procurement_requests` предоставлена OWNER, ADMIN, PROCUREMENT_MANAGER и BUYER; VIEWER остаётся read-only. Cycle creation блокирует source Order, запрещает второй DRAFT/IN_PROGRESS cycle, показывает latestCycle любого статуса и требует явного подтверждения перед созданием следующего цикла после COMPLETED/CANCELLED.

Persistent UI читает данные через 2E-D API, включает active organizationId в React Query keys и поддерживает suppliers, offers/revisions, allocations, generation/status/reference для SupplierPurchaseOrders. В 2F-B добавлены receipts/discrepancies, posted-receipt fulfillment и PO event history. На этапе первоначального 2F-A smoke test OWNER в organization `nova` видел пустые source orders и requests (HTTP 200); затем 2F-C импортировал специально подготовленный test order, а 2F-D проверил его полный procurement flow. Полный CI после 2F-B — 150 unit + 45 integration + 16 E2E = **211/211**, Prisma generate, `next typegen && tsc --noEmit`, ESLint и Next.js build — PASS. Коммиты `cb24ca5`, `88ae791` и `56eda6e` опубликованы. Prisma schema и migrations в 2F-A/2F-B не менялись. Реальные production source Orders по-прежнему должны поступать из upstream/ERP; demo Order №853933 и `demo-offers.ts` не импортируются.

Публичный Procurement Workspace на `/` остаётся изолированной демонстрацией. Отдельная persistent-версия размещена на `/procurement`; в этапах 2F-A и 2F-B реализованы suppliers, offers/revisions, allocations, supplier POs, receipts/discrepancies, fulfillment и PO event history.

### Этапы 2F-C / 2F-D — upstream import и end-to-end verification

2F-C добавил ручной CSV/XLSX import source Orders в активную Organization с preview, validation, atomic commit, tenant-scoped external identity и idempotent replay. 2F-D подтвердил вручную сквозной процесс от source Order через procurement cycle, offers, allocations, PO, receipt и discrepancy. Проверка выполнялась на локальной БД в тестовой организации `nova`; демонстрационная заявка №853933 и training fixtures не импортировались в коммерческий tenant.

### Что ещё не подключено к пользовательскому потоку

Публичная `/` по-прежнему использует React state и training fixtures. Authenticated `/procurement` подключает suppliers, offers/revisions, allocations, supplier purchase orders, receipts/discrepancies, fulfillment и PO event history к PostgreSQL через protected API. Upstream order ingestion поддерживает ручной CSV/XLSX import, но автоматический ERP connector, scheduled synchronization, изменение ранее импортированных source Orders и масштабная batch ingestion остаются отдельными будущими задачами. Публичный demo order №853933 остаётся read-only; training fixtures нельзя импортировать в коммерческие таблицы.

### Правила для следующих этапов

- Все FK между закупочными сущностями должны включать tenant boundary через `organizationId` или composite FK к родительской сущности с проверенной организацией.
- `ProcurementRequestItem` должен ссылаться на исходный `OrderItem` по `databaseId` / UUID, не по `position`.
- Один исходный заказ может иметь несколько procurement cycles; номер цикла уникален в рамках пары organization + order.
- Snapshot поля `clientName`, `requestedQuantity`, `unit`, `position` фиксируют исходную потребность на момент создания закупочного цикла и защищены от изменения; новые условия оформлять новым циклом.
- `OfferRevision` append-only: изменившиеся коммерческие условия всегда создаются новой редакцией.
- `ProcurementAllocation` должна ссылаться на точную редакцию; не переписывать цену у уже выбранной версии.
- Все allocation limits проверять в транзакции; PostgreSQL trigger блокирует строку закупочной позиции и проверяет совокупное количество.
- Не создавать реальные Supplier / offers из `demo-offers.ts`; training fixtures никогда не должны молча становиться коммерческими данными.
- Не удалять и не пересоздавать существующие `Order`, `OrderItem`, `Payer`, `Invoice`.

## 11. Рабочие правила и безопасность

- Отвечать пользователю на русском.
- Работать в PowerShell, давать команды для Windows и объяснять, из какой папки их запускать.
- Пользователь предпочитает крупные законченные пакеты, несколько осмысленных коммитов и полный `bun run ci` после крупных изменений.
- Не менять Production без проверки цели подключения; различать локальный `localhost:5734`, Neon pooled и Neon direct.
- Перед опасной командой явно указывать, к какой базе она подключается.
- Не использовать `docker compose down -v`.
- Не добавлять `cabinet.zip` или другие snapshot archives в Git.
- Не просить присылать `.env`, `.env.local`, секреты, полный connection string или Vercel OIDC token.
- Сначала разрабатывать на отдельной feature-ветке; для изменений `main` использовать PR/Preview и проверку Vercel.
- Не запускать `prisma db seed` против Production.

## 12. Следующие задачи — текущий план

### Текущая ветка

`feat/procurement-persistence`. Последний подтверждённый опубликованный commit — `f6f1e1d` (`Add upstream order CSV and XLSX import`) в `cabinet/feat/procurement-persistence`. После него локально добавлены forward migration `20270102180000_fix_order_external_identity_check` и regression assertion в `tests/unit/upstream-order-import-migration.test.ts`; миграция применена только к local `localhost:5734/buyer_cabinet`, полный CI после неё прошёл 237/237. 2F-C UI smoke test и полный 2F-D manual flow подтверждены. Follow-up migration/test ещё не подтверждены как commit/push. Следующий шаг — свежая проверка git status/log/remote graph, review полного diff, затем подготовка изолированной Preview DB; не делать merge/rebase и не затрагивать Production автоматически.

### Статус persistence

- Этап 1 — разделение числового UI ID и UUID `OrderItem`: PATCH применён пользователем, полный CI прошёл.
- Этап 2A — `Organization`, `Supplier`, `Order.organizationId`: миграция `20261221183000_add_organizations_and_suppliers` применена пользователем к локальной PostgreSQL; полный `bun run ci` прошёл (64 unit + 6 integration + 15 E2E = 85 тестов).
- Этап 2B — `ProcurementRequest` / `ProcurementRequestItem`: миграция `20261221190000_add_procurement_requests` применена пользователем к локальной PostgreSQL; seed выполнен, полный `bun run ci` прошёл (69 unit + 6 integration + 15 E2E = 90 тестов). Commit: `fdbcefb`.
- Этап 2C — `SupplierOffer`, `OfferRevision`, `ProcurementAllocation`: миграция применена пользователем, seed выполнен, полный CI прошёл (75 unit + 6 integration + 15 E2E = 96); commit `90015fa`.
- Этап 2D — `SupplierPurchaseOrder`, `SupplierPurchaseOrderItem` и атомарная SQL-генерация. Миграции `20261221200000_add_supplier_purchase_orders` и `20261221201000_fix_supplier_purchase_order_generation_ambiguity` применены к локальной PostgreSQL. Полный CI прошёл: 87 unit + 10 integration + 15 E2E = 112; commit `a208dbb`.

### Следующие этапы

1. 2E-A: завершён; полный локальный CI 120/120. Восемь multi-session / fault-injection tests описаны в `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.
2. 2E-B: завершён и опубликован (`0d0e46d`); CI 139/139. Migration receipts/events применена только к local DB.
3. 2E-C: custom authentication/authorization завершена и опубликована (`b588289`); CI 173/173; local migration применена только к `localhost:5734`.
4. 2E-D: protected procurement APIs завершены и опубликованы (`d2b365d`); CI 192/192; schema migration отсутствует.
5. 2F-A: persistent Procurement Workspace завершён и опубликован (`cb24ca5`); CI 205/205; OWNER smoke test подтверждён.
6. 2F-B: receipts/discrepancies workspace завершён и опубликован (`56eda6e`); CI 211/211; UI flow подтверждён в ручном сценарии 2F-D.
7. 2F-C: CSV/XLSX upstream import завершён и опубликован (`f6f1e1d`); local migration `20261228160000_add_source_order_import_identity` применена, UI exact-replay smoke test подтверждён.
8. 2F-D: полный локальный end-to-end smoke test от source import до PO, receipt и discrepancy closure подтверждён 2 января 2027 г. на тестовых данных `nova`.
9. Merge-prep fix: forward migration `20270102180000_fix_order_external_identity_check` и migration contract test добавлены локально; migration применена только к local DB. Полный CI после fix — **237/237**. Требуется review фактического Git diff, затем отдельный commit/push feature branch после согласования.
10. **Перед merge в `main`:** выполнить отложенную Preview DB alignment задачу из раздела 8 (изолированная Neon Preview branch, обе Preview connection variables на один branch, проверка migration history, apply pending migrations только в Preview, redeploy и smoke tests). До этого не менять Preview env и не выполнять удалённые migrations.
11. Перед Production release: отдельная migration rehearsal / backup review, permissions review и явное согласование. Не применять 2E-B и последующие migrations к Production автоматически.

## 13. Ключевые подтверждённые результаты

- Production Buyer Cabinet работает на `https://buyer-cabinet-prisma-online.vercel.app/`; Production в рамках persistence-пакетов не изменялся.
- Основной Production SEO domain синхронизирован с этим URL.
- Favicon и OG image опубликованы; публичный OG PNG отвечает HTTP 200.
- Telegram social card после обновления кэша подтверждена пользователем как корректная.
- Первый persistence-пакет (UUID `OrderItem`) прошёл полный локальный `bun run ci`: 60 unit + 6 integration + 15 E2E = 81 тест.
- Пакет 2A применён пользователем к локальной PostgreSQL: migration `20261221183000_add_organizations_and_suppliers` завершилась успешно.
- После 2A полный локальный `bun run ci` прошёл: 64 unit + 6 integration + 15 E2E = 85 тестов; Prisma generate, TypeScript, ESLint и Next.js production build — PASS.
- Пакет 2B применён пользователем: `ProcurementRequest`, `ProcurementRequestItem`, guarded demo backfill и idempotent demo seed; полный CI — 90/90 тестов.
- Пакет 2C применён пользователем: `SupplierOffer`, `OfferRevision`, `ProcurementAllocation`, immutable revisions и DB-level allocation guards; commit `90015fa`, полный CI — 96/96.
- Пакет 2D успешно применён к локальной БД; PostgreSQL generation integration tests прошли 4/4, CI на точке 2D — 112/112; commit `a208dbb`. Затем 2E-A добавил 8 multi-session tests; пользовательский полный CI — 120/120; commit `7ae0fd1`.
- Публичный Procurement Workspace на `/` остаётся demo UI. 2F-A/2F-B добавили authenticated `/procurement` с persistent suppliers/offers/allocations/PO/receipts/discrepancies; commits `cb24ca5` и `56eda6e`, pushed. 2F-C (`f6f1e1d`) добавил ручной CSV/XLSX upstream order import; local import migration применена, CSV/XLSX exact replay smoke test подтверждён. 2F-D end-to-end закупочный/receipt/discrepancy flow проверен вручную 2 января 2027 г. Последний полный локальный CI после migration fix — 237/237.
- Этап 2E-B завершён и прошёл полный локальный CI 139/139; commit `0d0e46d` находится на удалённой feature-ветке. Его migration не применялась к Neon / Production.
- Vercel Preview 24 декабря 2026 г. возвращал Prisma P2022 (`ColumnNotFound`) на `/api/orders/853933`, модель `Order`. Причина требует проверки Preview DB; исправление намеренно отложено до подготовки merge в `main`.

## 15. Последнее состояние handoff

- **Дата актуализации:** 2 января 2027 г.
- Последний подтверждённый опубликованный feature commit — `f6f1e1d` (`Add upstream order CSV and XLSX import`) в `cabinet/feat/procurement-persistence`. Локальный follow-up пока не подтверждён как commit/push: `prisma/migrations/20270102180000_fix_order_external_identity_check/` и обновление `tests/unit/upstream-order-import-migration.test.ts`. Перед Git operations повторно проверить `git status --short`, `git diff --check`, `git log` и upstream; не считать рабочую директорию чистой без проверки.
- Последний проверенный `cabinet/main` — `eee9992` (PR #6). При последней graph-проверке `cabinet/main...HEAD` показывал `2 9`, common base `7ae0fd1`; main-only commits `6904122` и `eee9992` являются merge commits, tree которых совпадает со tree второго parent. Обязательно повторить `git fetch cabinet` и branch comparison перед PR; не делать merge/rebase автоматически.
- 2F-C завершён: CSV/XLSX import, local migration `20261228160000_add_source_order_import_identity`, exact replay test руками подтверждён на `BC-TEST-ORDER-001` (2 positions).
- 2F-D end-to-end flow подтверждён вручную на local-only test data в `nova`: source order → procurement cycle → supplier/offers → allocations → PO → receipt post → discrepancy closure. PO `PO-20270102-00000430`, receipt `RCV-20270102-00000317`, total 1 590 RUB, 9 PO events. После refresh ключевые записи сохранились. Отдельно перепроверить отображение закрытого discrepancy после reload: пользователь видел его закрытие/written-off на предыдущем экране, но повторно загруженная сводка не показала его детали.
- Fulfillment semantics: PO `FULFILLED` определяется полным `receivedQuantity` из POSTED receipts, не accepted quantity; повреждённые/отклонённые физически полученные единицы не мешают FULFILLED при наличии discrepancy. Перед Production release подтвердить это бизнес-определение.
- Merge-prep SQL review выявил PostgreSQL CHECK-constraint issue в 2F-C: исходное равенство не запрещало `externalIdentityKey = NULL` из-за поведения CHECK на `UNKNOWN`. До fix 8 local Orders проверены: missing key = 0, mismatched key = 0. Историческая 2F-C migration не менялась; добавлена forward migration `20270102180000_fix_order_external_identity_check` с явным `IS NOT NULL`, применённая только локально. PostgreSQL подтвердил constraint `convalidated=true`; `prisma migrate status` сообщил schema up to date, 10 migrations found.
- Последний полный пользовательский `bun run ci` после forward fix (2 января 2027 г.) — **237/237**: 172 unit + 49 integration + 16 E2E; Prisma generate, typegen/TypeScript, ESLint и Next.js production build — PASS.
- Local database `localhost:5734/buyer_cabinet` содержит migrations 2E-B, 2E-C, 2F-C и forward fix. `DATABASE_URL` и `DATABASE_URL_UNPOOLED` непосредственно перед локальным deploy были подтверждены как `localhost:5734/buyer_cabinet`. `prisma migrate status` — up to date.
- **Neon Preview и Production не изменялись.** Production migration history по последней подтверждённой проверке остаётся на baseline 2A–2D (6 rows, initial + пять persistence migrations). Preview P2022 на `/api/orders/853933` (модель `Order`) от 24 декабря остаётся открытой задачей; поскольку ошибка предшествовала 2F-C, её причину нельзя автоматически приписать import migration.
- Следующая merge-prep задача: после review локального Git diff выполнить изолированное выравнивание Preview DB согласно разделу 8 — отдельная Neon Preview branch от Production baseline, обе Preview DB variables на один Preview endpoint, migration-history/schema check, применение необходимых миграций только в Preview, новый Preview deployment и smoke tests `/api/health`, `/api/orders/853933`, auth и `/procurement` плюс CSV/XLSX на тестовой организации. Production variables и Production DB не трогать.
- Перед Production release — отдельная rehearsal/backup review, проверка permissions и явное согласование. Не повторять migrations 2A–2D на Production; 2E-B, 2E-C, 2F-C и forward fix не применять к Production автоматически.
