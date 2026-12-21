# Procurement Persistence — 2E audit

**Дата:** 21 декабря 2026 г.
**Исходный snapshot:** `cabinet-2e-source.zip`
**Последний подтверждённый commit по выводу пользователя:** `a208dbb` (`Add persistent supplier purchase order generation`)
**Подтверждённый локальный CI после 2D:** 87 unit + 10 integration + 15 E2E = **112 passed**.
**Область аудита:** Prisma schema, SQL migrations 2C/2D/2D-fix, server-only generation helper, integration tests, API routes, package scripts и CI workflow.

## 1. Итог

Постоянная модель закупок 1–2D существует в локальной PostgreSQL и проходит подтверждённый пользователем полный CI. Критические правила распределения и формирования заказов в значительной степени закреплены на уровне PostgreSQL, а не только UI.

Однако текущая реализация **ещё не готова к публичному write API или подключению реального Procurement Workspace**. Главные блокеры: отсутствует аутентификация и membership/authorization; нет аудита действий; конкурентная работа генерации и распределений покрыта последовательными, но не настоящими multi-session тестами; статусы исполнения PO не связаны с фактами приёмки товара.

Это аудит исходного snapshot и прочитанных SQL/тестов. Новые concurrency stress tests в этой среде не запускались; полный CI здесь повторно не выполнялся. Результат 112/112 взят из предоставленного пользователем локального лога.

## 2. Что уже хорошо защищено

### 2.1 Tenant referential integrity

- Организационные связи в закупочных моделях используют составные FK и дополнительные CHECK constraints, связывающие повторённые tenant columns с `organizationId`.
- `ProcurementRequestItem` привязан к исходному `OrderItem` через UUID `sourceOrderItemId`, а не через отображаемый номер позиции.
- `SupplierOffer`, `OfferRevision`, `ProcurementAllocation`, `SupplierPurchaseOrder` и строки PO имеют tenant-scoped отношения.
- Это обеспечивает **целостность ссылок в БД**, но не заменяет авторизацию пользователя и фильтрацию запросов по активной организации.

### 2.2 Offer revisions и allocations

- `OfferRevision` — append-only: UPDATE/DELETE запрещены; новые коммерческие условия должны добавляться новой редакцией.
- Номер редакции создаётся под блокировками родительских строк и имеет уникальное ограничение.
- Allocation trigger блокирует `ProcurementRequestItem`, затем `ProcurementRequest` и `SupplierOffer`; проверяет открытость цикла, активность предложения, принадлежность редакции, минимальную партию, остаток, срок действия и суммарное количество по позиции.
- У предложения с активным распределением нельзя сменить статус на `WITHDRAWN`; withdrawn нельзя реактивировать.
- Snapshot полей `ProcurementRequestItem` защищены от изменения.

### 2.3 Supplier purchase orders

- Генерация выполняется одной SQL-функцией; вызов выполняется в транзакционном контексте PostgreSQL.
- Функция блокирует `ProcurementRequest FOR UPDATE`, проверяет полный allocation и актуальность выбранных редакций.
- Уникальность `(organizationId, procurementRequestId, supplierId)` ограничивает один PO на поставщика в пределах цикла; уникальность allocation в строках PO не позволяет связать одно распределение с двумя строками заказа.
- Повторный **последовательный** вызов для COMPLETED цикла возвращает уже созданные заказы; пользовательские integration tests это подтвердили.
- PO header и item snapshots защищены от UPDATE/DELETE; есть проверки соответствия снимка выбранному allocation/revision, точной суммы строк и header total.
- Переход закупочного цикла в COMPLETED проверяет, что все позиции распределены полностью, а каждое распределение включено в строку PO.
- Последняя forward migration фиксирует `#variable_conflict use_column` в PL/pgSQL-функции для устранения неоднозначности output-поля `supplierId`.

## 3. Concurrency audit — что доказано и что ещё нет

| Сценарий | Механизм в коде | Что подтверждено |
|---|---|---|
| Два allocation для одной request item | `FOR UPDATE` на строке `ProcurementRequestItem`, затем lock request и суммирование текущих allocations | Статическая проверка SQL; независимая параллельная сессия не тестировалась |
| Одновременная генерация одного цикла | `FOR UPDATE` на `ProcurementRequest`; unique ключи на PO и allocation item | Последовательный повторный вызов проверен; конкурентный вызов двумя клиентами не проверен |
| Allocation одновременно с generation | Allocation trigger и генератор сериализуются через строку `ProcurementRequest`; после ожидания allocation видит terminal status и должен быть отклонён | Поведение следует из порядка блокировок и проверок; нужен multi-connection integration test |
| Добавление новой OfferRevision параллельно с allocation/generation | Revision trigger блокирует request item, request и offer; revision immutable | Структурно согласовано, но race tests отсутствуют |
| Withdraw offer параллельно с allocation/generation | Offer update guard проверяет существующие allocations; allocation trigger блокирует offer | Требуется multi-session test для гонки withdraw/allocate |
| Ошибка посередине формирования группы PO | Генерация одной SQL-функцией, ограничения и триггеры PostgreSQL | Общая атомарность PostgreSQL предполагается; нужен fault-injection test, который подтверждает отсутствие частичного набора после rollback |

**Вывод:** lock-based подход выглядит разумно, но “защищено от гонок” пока нельзя считать полностью доказанным. Следующий пакет должен добавить минимум два независимых `PoolClient` и синхронизировать их через barrier/promise, а не запускать два вызова последовательно на одном соединении.

Рекомендуемые интеграционные сценарии:

1. Два параллельных `generate_supplier_purchase_orders` для одного цикла: оба вызова завершаются согласованным результатом; в БД остаётся ровно один набор PO/PO items.
2. Два параллельных allocation на одну позицию, сумма которых больше requested quantity: максимум один коммитится, суммарная величина никогда не превышает запрос.
3. Allocation против генерации: итог должен быть либо корректный полный набор PO, либо контролируемый отказ/rollback; не допускается завершение цикла с “потерянным” allocation.
4. Withdraw/revision change против allocation и generation: итоговое состояние должно соответствовать сериализованному порядку транзакций; withdrawn/expired/review-required редакция не должна попасть в PO.
5. Fault injection после вставки header или части lines: транзакция целиком откатывается, нет partial PO и request остаётся открытым.

## 4. Жизненный цикл SupplierPurchaseOrder — существенные пробелы

Текущая допустимая state machine:

- `DRAFT → ISSUED | CANCELLED`
- `ISSUED → ACKNOWLEDGED | CANCELLED`
- `ACKNOWLEDGED → PARTIALLY_FULFILLED | FULFILLED | CANCELLED`
- `PARTIALLY_FULFILLED → FULFILLED | CANCELLED`
- `FULFILLED` и `CANCELLED` — terminal.

DB trigger проверяет только допустимость перехода статуса. В схеме пока нет receipt/delivery сущностей и количеств приёмки по строке заказа. Поэтому переходы `PARTIALLY_FULFILLED` и `FULFILLED` сейчас не доказывают, что товар действительно отгружен/получен и принят.

Также отсутствуют отдельные поля/события для `issuedAt`, `acknowledgedAt`, `cancelledAt`, актёра, причины отмены, внешнего номера заказа поставщика, доказательства отправки/ответа и истории “кто/когда/почему изменил статус”. `updatedAt` не является аудитом и не хранит предыдущие значения.

Рекомендации до реального исполнения заказов:

- добавить append-only `SupplierPurchaseOrderEvent`/audit log с `organizationId`, `purchaseOrderId`, event type, from/to status, actor/user id, timestamp, reason, metadata/correlation id;
- добавить `SupplierDelivery` / `SupplierReceipt` и receipt lines с ordered/received/accepted/rejected quantities, датами и ссылками на PO item;
- переход к `PARTIALLY_FULFILLED`/`FULFILLED` разрешать только через расчёт по receipt lines в транзакции;
- добавить `issuedAt` / `acknowledgedAt` / `cancelledAt` и причины/внешние ссылки, либо получить те же сведения из event log;
- определить семантику отмены. Генерация переводит ProcurementRequest в `COMPLETED`; повторный вызов возвращает тот же набор PO, даже если один из PO позже CANCELLED. Поэтому отмена PO **не создаёт автоматически новый PO** в том же цикле. Повторное оформление должно идти через новый `ProcurementRequest` cycle или явно спроектированный supersession workflow; это нужно закрепить бизнес-правилом.

## 5. Authentication / tenant authorization — блокер для API

В текущем snapshot не обнаружены User, OrganizationMembership, роли, permissions, session provider или auth middleware. Есть только `Organization.isDemo` и server-only helper:

`src/entities/procurement/api/generate-supplier-purchase-orders.ts`

Helper принимает `organizationId` от вызывающей стороны и вызывает SQL function. Комментарий требует от будущего caller проверить пользователя и организацию, но сама функция этого не делает.

`import "server-only"` предотвращает включение модуля в client bundle; это не authentication и не authorization. Composite FK также только проверяют, что строки связаны с одной организацией. Они не доказывают, что текущий пользователь является членом этой организации или обладает правом выпускать PO.

Перед любым публичным procurement mutation API необходимо:

1. выбрать и подключить auth provider;
2. завести внутренний User ID и `OrganizationMembership` с active/suspended membership;
3. определить минимальные capabilities (например `procurement.read`, `offers.manage`, `allocations.manage`, `purchase_orders.issue`, `purchase_orders.cancel`, `receipts.manage`, `organization.manage`);
4. выводить активную организацию из проверенной server session и membership, а не доверять `organizationId` из JSON/body/query;
5. на каждом server action/route handler повторно проверять membership и capability; tenant-scoped SQL/Prisma queries должны использовать серверный org context;
6. записывать actor и результат мутации в audit log;
7. добавить tests на попытки доступа к чужой организации (IDOR/cross-tenant).

Провайдер аутентификации из исходного кода не следует; это осознанное решение, которое нужно согласовать до разработки auth-слоя, а не угадывать.

## 6. Demo tenant policy

`Organization.isDemo` — флаг, не полноценное ограничение доступа. В текущих SQL-функциях/триггерах не обнаружена общая политика, запрещающая реальное коммерческое оформление для demo organization. До публичных write endpoints нужно решить:

- либо demo tenant строго read-only для persistent commercial models;
- либо demo операции изолированы в отдельном sandbox mode, не создают юридически значимые PO и явно помечены как training.

Предпочтительная безопасная исходная политика: запретить generation/issue/receipt для `isDemo = true`, пока нет явно выделенного sandbox workflow. Проверку demo policy следует делать на сервере и/или в DB function, а не только скрывать кнопки в UI.

## 7. Рекомендуемый план

### 2E-A — concurrency и integrity tests

- добавить multi-connection tests для конкурирующих allocation, generation, withdraw/revision и rollback;
- проверить database state после каждого победившего/проигравшего сценария;
- провести review lock order, timeout/retry и deadlock handling;
- проверить ограничения BIGINT totals и повторный генератор после timeout клиента.

### 2E-B — lifecycle и audit

- согласовать отмену/повторное оформление и терминальность procurement cycle;
- спроектировать PO event log;
- спроектировать delivery/receipt модели до разрешения статусов fulfillment;
- определить выпуск/отправку/acknowledgement и внешние reference fields.

### 2E-C — authentication и membership

- выбрать auth provider;
- спроектировать User + OrganizationMembership и capabilities;
- выбрать UX активной организации и правила multi-organization membership;
- определить демо-политику.

### 2E-D — protected API

Только после 2E-C делать CRUD и команды для supplier/offer/revision/allocation/PO. `organizationId` должен выводиться из доверенной server context. Включить cross-tenant/IDOR тесты, rate limiting на чувствительные команды, idempotency key там, где клиент может повторять запрос, и аудит актёра.

### 2F — подключение Procurement Workspace

Подключать UI к persistent API после готовности auth, tenant authorization, event audit и бизнес-правил; training fixtures не переносить в коммерческие таблицы.

## 8. Проверки и ограничения данного аудита

- Source ZIP прочитан; Prisma schema, миграции 2C/2D/2D-fix, helper, API routes, tests, package scripts и CI workflow статически просмотрены.
- Последний пользовательский CI в чате: 87 unit + 10 integration + 15 E2E = 112 passed; Next.js build успешно завершился.
- В этой среде не запускались PostgreSQL concurrency stress tests и полный `bun run ci`.
- Production/Neon migrations 2A–2D пользователем не выполнялись; локальная база указана как `localhost:5734`.
- Публичный procurement API и auth не реализованы; этот аудит не создаёт их.
