# Procurement Persistence — 2E architecture audit

**Дата обновления:** 23 декабря 2026 г.
**Исходный feature snapshot:** `cabinet-2e-b-source.zip`.
**Подтверждённый feature commit до этого пакета:** `7ae0fd1` (`Add PostgreSQL concurrency coverage for procurement`).
**Подтверждённый локальный CI после 2E-A:** 87 unit + 18 integration + 15 E2E = **120 passed**; Prisma generate, TypeScript, ESLint и Next.js production build — PASS.
**Production:** пользователь подтвердил восстановление приложения после применения persistence migrations 2A–2D к настоящей Neon Primary (`main`).

## 1. Итог

Этапы 1–2D создают persistent foundation для procurement: Organization / Supplier, procurement cycles, offers / revisions / allocations и supplier purchase orders. Этап 2E-A добавляет независимые PostgreSQL sessions и fault injection tests; пользовательский полный CI 120/120 подтвердил этот пакет.

**Публичный procurement write API по-прежнему не готов.** В исходном проекте нет аутентификации, User, OrganizationMembership и реального tenant authorization. `server-only`, composite FK и opaque actor reference не заменяют проверку пользователя и его прав.

Пакет 2E-B в этом source update добавляет database lifecycle для supplier receipts, discrepancies и append-only purchase-order events. Он подготовлен, но ещё не применён пользователем и не подтверждён локальным PostgreSQL test / full CI. Его нельзя считать production-ready до локальной проверки.

## 2. Что подтверждено до 2E-B

### Tenant referential integrity

- Организационные связи закупочных моделей используют composite FK и CHECK constraints, связывающие повторённые tenant columns с `organizationId`.
- `ProcurementRequestItem` привязан к исходному `OrderItem` по UUID `sourceOrderItemId`, а не по display position.
- SupplierOffer, OfferRevision, ProcurementAllocation, SupplierPurchaseOrder и строки PO имеют tenant-scoped отношения.
- Эти ограничения доказывают целостность ссылок в БД, но не членство пользователя в организации.

### Offers, allocations и PO generation

- OfferRevision является append-only; новые коммерческие условия создаются отдельной редакцией.
- Allocation trigger сериализует изменения на строках request item / request / offer и проверяет лимиты, состояние предложения, редакцию и суммарное количество.
- Генерация PO выполняется атомарной SQL-функцией под блокировкой ProcurementRequest; unique keys не допускают повторный PO для одного supplier в одном procurement cycle.
- PO header и item snapshots защищены от изменения; суммы сверяются на уровне PostgreSQL.
- 2E-A добавляет независимые session tests для конкурентной генерации, allocation, revision / withdrawal races и rollback after fault injection. Пользователь сообщил полный CI 120/120.

### Production persistence

- Настоящая Neon Production ветка — `main` / Primary; пользователь подтвердил endpoint `ep-hidden-haze` (Direct) и соответствующий pooled endpoint.
- На этой базе пользователь применил миграции 2A–2D: 6 migration rows вместе с initial migration, без rollback.
- Прямые SQL-проверки подтвердили Organization=1, ProcurementRequest=1, ProcurementRequestItem=10, Order №853933=1 и OrderItem=10.
- Сгенерированный Prisma Client проекта с PrismaNeon успешно прочитал заявку №853933, payer, invoice и 10 items.
- Пользователь подтвердил, что Production сайт снова работает после согласования Vercel DATABASE_URL / DATABASE_URL_UNPOOLED с одним и тем же Production endpoint.
- Второй Neon endpoint, который ранее ошибочно принимали за Production (`ep-restless-cherry`), не является подтверждённой Primary. Не использовать его для дальнейших production операций.
- Создана резервная Neon branch `backup-before-prod-migrations-20261221`; тестовая branch `migration-rehearsal` использовалась для rehearsal.

## 3. Concurrency и integrity — статус 2E-A

В текущем исходнике `tests/integration/supplier-purchase-order-generation.test.ts` содержатся 12 сценариев: четыре базовых и восемь многосессионных / fault-injection. Подробное описание, изоляция фикстур и результаты находятся в `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.

**Результат:** пользовательский локальный `bun run ci` после применения 2E-A — 120/120. Это подтверждённый пользователем результат; тесты не выполнялись заново в текущей среде генерации архива.

## 4. 2E-B — lifecycle receipts и audit (подготовлено, не проверено запуском)

Новая migration `20261223120000_add_supplier_receipts_and_po_events` добавляет:

- `SupplierReceipt` и `SupplierReceiptItem` для draft / posted / voided receipts и фактического количества;
- `SupplierDiscrepancy` для shortage, damage, quality, wrong item и other;
- `SupplierPurchaseOrderEvent` как append-only журнал изменений;
- однократное поле `SupplierPurchaseOrder.supplierReference` для внешнего номера PO поставщика;
- tenant-scoped composite FK, quantity checks, idempotency key по организации и DB functions `create_supplier_receipt`, `post_supplier_receipt`, `void_supplier_receipt`, `transition_supplier_purchase_order`.

Ключевые бизнес-правила:

- `PARTIALLY_FULFILLED` и `FULFILLED` нельзя устанавливать вручную; статус выводится из суммарных **posted received quantities** по всем строкам заказа.
- `FULFILLED` означает, что физически получено всё заказанное количество. Принятое и отклонённое количество хранятся отдельно; качество и damage отражаются расхождениями, не изменяя исторический факт received quantity.
- Перед `FULFILLED` не должно оставаться draft receipts. Draft receipt можно void с причиной; удалить receipt нельзя.
- Недостача требует SHORTAGE discrepancy точного количества `expected - received`. DAMAGE quantity не может превышать rejected quantity.
- Повторный `create_supplier_receipt` с тем же organization + idempotency key + тем же PO возвращает прежний receipt; если key привязан к другому PO в той же организации, функция отклоняет запрос. Повторный `post_supplier_receipt` для уже POSTED receipt возвращает прежний результат без повторного суммирования.
- Posted / voided receipt и их line snapshots неизменяемы. Discrepancy facts после post неизменяемы; OPEN discrepancy можно один раз RESOLVE или WAIVE с обязательной заметкой.
- PO status CANCELLED требует причины, не допускается при оставшихся draft receipts и является terminal. Повторное оформление — в новом ProcurementRequest cycle, не в завершённом цикле.
- События PO, receipt и discrepancy записываются append-only. События до установки migration не восстанавливаются; для ранее существующих PO создаётся baseline CREATED event с метаданными, что ранняя история недоступна.
- `actorReference` — непрозрачная строка для будущей интеграции с auth. Она не доказывает личность или permission. Прямой вызов функций без server-side authorization не подходит для публичного API.

`tests/integration/supplier-receipts.test.ts` добавляет девять local PostgreSQL integration scenarios; `tests/unit/supplier-receipts-migration.test.ts` — девять migration contract tests. Ожидаемый общий объём при неизменном 2E-A base: 96 unit + 27 integration + 15 E2E = **138 тестов**. Это target, не подтверждённый результат. Локальный прогон пользователя обязателен.

## 5. Authentication / tenant authorization — блокер для публичного API

В исходном проекте нет User, OrganizationMembership, role model, permission capabilities, session provider или auth middleware. `Organization.isDemo` — флаг, не access policy. `import "server-only"` предотвращает client bundle import, но не аутентифицирует пользователя.

Перед публичными procurement read / write routes необходимо:

1. выбрать и подключить auth provider;
2. завести внутренний User ID и OrganizationMembership с active / suspended состоянием;
3. определить capabilities: например `procurement.read`, `offers.manage`, `allocations.manage`, `purchase_orders.issue`, `purchase_orders.cancel`, `receipts.manage`;
4. получать organization context только из проверенной server session + membership;
5. проверять membership и capability на каждом server action / route handler;
6. записывать server-authenticated actor reference в audit events;
7. добавить IDOR / cross-tenant API tests.

Провайдера auth нельзя угадывать по текущему исходнику; его нужно согласовать отдельно.

## 6. Demo tenant policy

`Organization.isDemo` пока не является полноценной защитой от коммерческих операций. До публичных write endpoints нужно решить, будет ли demo tenant read-only либо будет иметь полностью изолированный sandbox. Training fixtures нельзя автоматически импортировать в коммерческие Supplier / Offer / Allocation / PO / Receipt records.

## 7. Следующие этапы

- **2E-B:** сначала локально сгенерировать Prisma Client, применить новую миграцию к локальному PostgreSQL `localhost:5734`, запустить два новых integration suites и полный CI. Не запускать эту миграцию на Neon/Production из этого patch.
- **2E-C:** выбрать auth provider и реализовать User / OrganizationMembership / capabilities.
- **2E-D:** protected procurement API, org context из доверенной server session, IDOR tests и audited mutations.
- **2F:** подключить Procurement Workspace к persistent API после auth / authorization.

## 8. Ограничения подготовки этого snapshot

- Архив `cabinet-2e-b-source.zip` прочитан; Prisma schema, SQL migrations, API/runtime files, 2E-A tests, package scripts и CI config проверены статически.
- В текущей среде подготовки нет Bun и PostgreSQL server/CLI; Prisma generate, schema validate, PostgreSQL migration execution и full CI для 2E-B здесь не запускались.
- 2E-B — локальный development package; Production/Neon не следует трогать до успешного локального CI, review SQL и отдельного согласования.
