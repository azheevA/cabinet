# Procurement Persistence — 2E-B receipt lifecycle and audit

**Статус:** подготовлено в feature source package; migration / tests ещё не запускались пользователем.
**Migration:** `20261223120000_add_supplier_receipts_and_po_events`.
**Базовая точка:** feature branch `feat/procurement-persistence`, commit `7ae0fd1`.
**Область:** persistence модели и PostgreSQL lifecycle rules. Public API, auth, UI и seed не входят в пакет.

## 1. Сущности

### SupplierReceipt

Receipt принадлежит одной Organization и одному SupplierPurchaseOrder. Имеет `receiptNumber`, `idempotencyKey`, внешний номер документа поставщика, `receivedAt`, `postedAt`, note и статус:

- `DRAFT` — редактируемый snapshot поступления;
- `POSTED` — факты поступления зафиксированы и неизменяемы;
- `VOIDED` — draft был отменён с причиной; это audit record, а не физическое удаление.

`(organizationId, idempotencyKey)` уникален. DB function `create_supplier_receipt` возвращает прежний receipt для повторного запроса с тем же ключом и тем же PO; если тот же ключ повторно передан для другого PO той же организации, операция отклоняется. Повтор в другой организации допускается.

### SupplierReceiptItem

Одна строка соответствует одной строке PO в одном receipt. Количества имеют разные значения и разные смыслы:

- `expectedQuantity` — количество, ожидавшееся в этой конкретной поставке;
- `receivedQuantity` — физически полученное количество;
- `acceptedQuantity` — принятое по качеству;
- `rejectedQuantity` — отклонённое / повреждённое количество.

DB CHECK требует `acceptedQuantity + rejectedQuantity = receivedQuantity`, а также неотрицательные значения и `receivedQuantity <= expectedQuantity`. Суммарное `expectedQuantity` новых posted receipts не может превышать остаток ordered quantity; это проверяется при posting под parent PO lock.

### SupplierDiscrepancy

Типы: `SHORTAGE`, `DAMAGE`, `QUALITY`, `WRONG_ITEM`, `OTHER`. Статус: `OPEN`, `RESOLVED`, `WAIVED`.

- При `expectedQuantity > receivedQuantity` обязательна одна SHORTAGE discrepancy на точное число недостающих единиц.
- Если `expectedQuantity = receivedQuantity`, SHORTAGE discrepancy не допускается.
- DAMAGE quantity не может превышать `rejectedQuantity`.
- QUALITY / WRONG_ITEM / OTHER quantity не может превышать `receivedQuantity`.
- На один receipt item допускается одна агрегированная discrepancy каждого вида; description содержит подробности.
- Discrepancy создаётся только пока receipt DRAFT. После posting immutable facts могут быть один раз закрыты как RESOLVED или WAIVED с обязательным `resolutionNote` и `resolvedAt`. Discrepancy в VOIDED receipt остаётся исторической записью и не может быть разрешена. Identity/link поля receipt items и discrepancies неизменяемы даже пока receipt DRAFT, чтобы нельзя было перенести уже зафиксированную строку в другой редактируемый receipt. Повторное открытие и редактирование зафиксированных фактов запрещено.

### SupplierPurchaseOrderEvent

Append-only журнал для PO transitions, supplier reference, receipt created / posted / voided, discrepancy recorded / resolved. Содержит `eventType`, from/to status, opaque `actorReference`, reason, correlationId, JSON metadata и timestamp с микросекундной точностью.

Для уже существующих PO migration создаёт только baseline `CREATED` event с `metadata.baseline = true` и `historyBeforeMigrationAvailable = false`. Она не пытается выдумать предыдущие события на основании `updatedAt`.

`actorReference` пока не является User FK и не является security boundary: auth provider, User и OrganizationMembership не реализованы.

## 2. PO lifecycle

Допустимые переходы:

- `DRAFT → ISSUED | CANCELLED`;
- `ISSUED → ACKNOWLEDGED | CANCELLED`;
- `ACKNOWLEDGED → PARTIALLY_FULFILLED | FULFILLED | CANCELLED`;
- `PARTIALLY_FULFILLED → FULFILLED | CANCELLED`;
- `FULFILLED` и `CANCELLED` — terminal.

`transition_supplier_purchase_order` требует non-empty reason для CANCELLED; DB trigger также отвергает переход в CANCELLED без transaction-local event reason. Cancel блокируется, пока у PO остаётся DRAFT receipt. DRAFT receipt сначала нужно явно void.

`PARTIALLY_FULFILLED` и `FULFILLED` нельзя назначить напрямую. Только `post_supplier_receipt` может изменить fulfillment status на основании суммарных `receivedQuantity` во всех POSTED receipts:

- `PARTIALLY_FULFILLED`: хотя бы одна единица физически получена, но остаётся ненулевой остаток хотя бы по одной строке;
- `FULFILLED`: по каждой строке накопленное физически полученное количество равно ordered quantity, и не остаётся DRAFT receipts.

В этой модели FULFILLED означает **полное физическое получение**, а не гарантированное качество. Accepted / rejected учитываются отдельно; открытые quality / damage discrepancies могут продолжать требовать решения.

Отмена после частичного исполнения закрывает оставшийся невыполненный объём; PO после CANCELLED нельзя повторно выпускать. Повторное оформление выполняется в новом ProcurementRequest cycle. Система не создаёт replacement PO автоматически.

`SupplierPurchaseOrder.supplierReference` можно записать один раз после ISSUED; изменение попадает в event log. Коммерческие snapshots остаются immutable.

## 3. Posting, idempotency and locking

`create_supplier_receipt`:

- key уникален в границах organization;
- повтор с тем же key + PO возвращает прежний receipt и `created=false`;
- повтор того же key для другого PO в той же organization завершается `23505`;
- race создания сериализуется уникальным индексом; `ON CONFLICT DO NOTHING` + повторное чтение возвращает победившую строку.

`post_supplier_receipt`:

1. находит receipt, затем блокирует PO `FOR UPDATE`, затем блокирует receipt `FOR UPDATE` (одинаковый lock order);
2. только DRAFT может быть опубликован; уже POSTED возвращается без повторной записи quantity/event;
3. проверяет наличие строк и outstanding quantity;
4. сверяет shortage / damage discrepancies;
5. фиксирует receipt POSTED;
6. пишет RECEIPT_POSTED event;
7. выводит PO status из cumulative posted received quantities и пишет status event через PO trigger.

`void_supplier_receipt` использует тот же lock order, требует reason, принимает только DRAFT и идемпотентно возвращает уже VOIDED receipt. POSTED receipts не void/delete.

PO row lock сериализует конкурирующие receipt postings для разных receipts одного PO и не позволяет over-receipt race.

## 4. Constraints and tenant boundary

Все relations от receipt / event включают organization boundary:

- Receipt → Organization и SupplierPurchaseOrder;
- ReceiptItem → Receipt и SupplierPurchaseOrderItem;
- Discrepancy → ReceiptItem;
- PO Event → Organization, PurchaseOrder и (optional) Receipt.

Prisma и SQL используют одинаковые составные unique keys / FK names. Composite FK не заменяют проверку membership — будущий API обязан получать organization из trusted server session.

## 5. Tests

`tests/unit/supplier-receipts-migration.test.ts` — 10 contract tests для SQL / schema consistency и безопасной очистки append-only PO events в committed integration fixtures. SQL text is normalized for LF/CRLF before multiline contract assertions.

`tests/integration/supplier-receipts.test.ts` — 9 local PostgreSQL scenarios:

1. PO events, supplier reference и append-only audit;
2. fulfillment status нельзя назначить без receipt;
3. partial receipt, shortage/damage, retry-safe posting и idempotent creation replay;
4. multi-receipt cumulative fulfillment и блокировка финального posting при оставшемся draft receipt;
5. shortage discrepancy обязательна и должна совпасть с разницей;
6. over-receipt блокируется;
7. posted receipt facts immutable, receipt/discrepancy identity links нельзя перепривязать, discrepancy resolution одноразовый и audited;
8. tenant-safe receipt lines, organization-scoped idempotency;
9. cancellation reason проверяется DB trigger и function, DRAFT receipt void, terminal cancellation.

Integration suite подключается **только** к `localhost` / `127.0.0.1`, port `5734`, database `buyer_cabinet`; к Neon и Production не подключается. Multi-session fixture cleanup removes the generated PO event rows before deleting the test purchase order; it disables the append-only event trigger only within that local cleanup transaction and re-enables it before commit. This does not weaken runtime/database event immutability.

## 6. Локальная проверка после применения PATCH

В PowerShell из корня `cabinet`:

```powershell
bun run db:generate
```

После Production-диагностики текущий PowerShell-сеанс может всё ещё содержать временные Neon overrides. Перед локальными миграциями удали только process-level overrides, чтобы `dotenv/config` загрузил локальные значения из `.env`:

```powershell
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:DATABASE_URL_UNPOOLED -ErrorAction SilentlyContinue
```

Проверь **обе** строки подключения — Prisma migrations используют `DATABASE_URL_UNPOOLED`, а integration tests используют `DATABASE_URL`. Оба URL должны указывать исключительно на локальную `buyer_cabinet` на `localhost:5734`:

```powershell
@'
import "dotenv/config";

for (const name of ["DATABASE_URL", "DATABASE_URL_UNPOOLED"]) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing; stop before database commands`);

  const url = new URL(value);
  if (
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.port !== "5734" ||
    url.pathname !== "/buyer_cabinet"
  ) {
    throw new Error(`${name} must target local buyer_cabinet on localhost:5734; stop`);
  }

  console.log(`${name}: ${url.hostname}:${url.port}${url.pathname} — local target confirmed`);
}
'@ | Set-Content .\.check-local-db-target.mjs -Encoding utf8

bun .\.check-local-db-target.mjs
Remove-Item .\.check-local-db-target.mjs
```

Только после двух успешных строк:

```powershell
bun run db:deploy
bunx vitest run tests/integration/supplier-purchase-order-generation.test.ts tests/integration/supplier-receipts.test.ts
bunx vitest run tests/unit/supplier-receipts-migration.test.ts
bun run ci
```

После `bun run ci` ожидаем при неизменном 2E-A base: 97 unit + 27 integration + 15 E2E = 139 tests. Это ожидаемый счётчик, а не предварительно заявленный результат.

**Не запускай этот migration на Neon / Production.** После локального успешного CI нужно отдельно review-нуть SQL, commit/push feature branch и согласовать следующий deployment plan. `db:seed` не требуется.
