# Buyer Cabinet — Handoff

**Дата обновления:** 24 декабря 2026 г.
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

Миграция 2E-B проверена только локально. Она **не применена к Neon Preview или Production**. Production по-прежнему содержит migrations 2A–2D; перед merge и отдельным релизом требуется безопасно подготовить Preview DB и отдельно согласовать Production migration.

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

### Procurement Workspace — текущее состояние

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

## 3. Стек и архитектура

- Next.js 16.5.1, App Router, React 19.3.1, TypeScript 5.9.3.
- Bun; `package.json` фиксирует `packageManager: bun@1.3.14`.
- FSD-структура: `src/_pages`, `src/widgets`, `src/features`, `src/entities`, `src/shared`; `app/` содержит Next routes/layout/API.
- Tailwind CSS 4.1.18, собственные UI-компоненты, lucide-react 0.468.0.
- TanStack Query 5.90.11.
- PostgreSQL 18 Alpine локально; Neon PostgreSQL в Production.
- Prisma ORM 7.10.1, `@prisma/adapter-pg` для локального PostgreSQL и `@prisma/adapter-neon` для Neon.
- Vitest 4.0.15; Playwright 1.60.0.
- GitHub Actions CI; Vercel deployment.

### Основные файлы

- `app/` — Next App Router, страницы и API Route Handlers.
- `app/api/health/route.ts` — health endpoint.
- `app/api/orders/[number]/route.ts` — API получения заявки.
- `src/entities/order/api/get-order.ts` — загрузка заявки; при настроенном `DATABASE_URL` работает с Prisma, при `USE_DEMO_DATA=true` или отсутствии DB URL использует demo fixture.
- `src/entities/order/model/demo-order.json` — источник демонстрационных данных.
- `src/entities/order/model/types.ts` — frontend-типы заказа; API сохраняет числовой `OrderItem.id` для UI и передаёт UUID БД отдельно как `databaseId`.
- `src/entities/procurement/model/types.ts` — текущие frontend-типы закупочного демо.
- `src/entities/procurement/model/demo-offers.ts` — генерация учебных предложений и training suppliers.
- `src/entities/procurement/api/generate-supplier-purchase-orders.ts` — server-only helper атомарной генерации заказов поставщикам; публичный route пока отсутствует.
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
- `prisma/seed.ts` — загрузка учебной заявки №853933.
- `prisma/seed-safety.ts` — защита seed от случайного запуска на Production/удалённой БД без подтверждения.
- `public/materials/invoice-demo.pdf` — учебный PDF-счёт.
- `public/og/buyer-cabinet.png` — OG image.
- `tests/unit/`, `tests/integration/`, `tests/e2e/` — автоматические тесты.
- `.github/workflows/ci.yml` — CI workflow.

## 4. Prisma, текущая схема БД и идентификаторы

Текущая Prisma-схема включает модели:

- `Organization` и `Supplier` — организационная основа и справочник реальных поставщиков;
- `Order`, `Payer`, `Invoice`, `OrderItem` — исходная заявка и связанные документы;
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

В составе этапа 2D добавлены Prisma-модели, SQL migrations, migration-contract tests, PostgreSQL integration tests и server-only helper без публичного API route; обе миграции применены к локальной БД. DB integration test подключается только к локальному `localhost/127.0.0.1:5734/buyer_cabinet`, создаёт fixture внутри транзакции и откатывает её; к Neon/Production он не подключается. GitHub Actions поднимает PostgreSQL 18 service и применяет миграции перед CI. Локальный интеграционный тест включается только при точном совпадении host, port и database; в остальных случаях он пропускается. Подготовленный пакет 2E-C обновляет helper: он получает tenant из проверенной server session и требует `manage_purchase_orders`; публичный route всё ещё отсутствует.

### Supplier Receipts и Purchase Order Events — пакет 2E-B

Этап 2E-B добавляет:

- `SupplierReceipt` и `SupplierReceiptItem` с tenant-safe composite relations и snapshot-данными;
- идемпотентное создание receipt, однократную публикацию (post) и явную отмену draft через SQL functions;
- контроль ожидаемого, полученного, принятого и отклонённого количества;
- `SupplierDiscrepancy` для фиксации и разрешения расхождений;
- `SupplierPurchaseOrderEvent` как append-only журнал жизненного цикла заказа поставщику;
- вычисление fulfillment по совокупным posted receipts; UI и публичных receipt API пока нет.

PostgreSQL integration tests для receipts и PO generation проходят локально. В `vitest.config.ts` отключён параллельный запуск test files, чтобы исключить deadlock в общей cleanup-инфраструктуре; concurrency-сценарии внутри PO generation suite по-прежнему проверяют независимые PostgreSQL sessions. Для очистки изолированных тестовых fixtures append-only trigger временно отключается только внутри локальной test cleanup transaction; runtime-ограничение неизменяемости событий сохраняется.

### Что ещё не подключено к пользовательскому потоку

Предложения/редакции/распределения и receipts пока не управляются из Procurement Workspace через защищённые persistent API; UI по-прежнему использует React state и training fixtures. Публичные write API, проверенная аутентификация/авторизация (пакет 2E-C подготовлен, ожидает локальной проверки), роли / capabilities и подключение интерфейса к persistent-моделям остаются следующими этапами.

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

Последний подтверждённый пользователем полный локальный `bun run ci` — после этапа 2E-B, 24 декабря 2026 г.:

| Проверка | Результат |
|---|---:|
| Unit | 97 passed |
| Integration | 27 passed |
| Playwright E2E | 15 passed |
| Всего автоматизированных тестов | **139 passed** |
| Prisma generate | PASS |
| TypeScript (`tsc --noEmit`) | PASS |
| ESLint (`--max-warnings=0`) | PASS |
| Next.js production build | PASS |

Миграции 2A–2D применены к локальной PostgreSQL `localhost:5734` и к Neon Production Primary (`main`). Локальная 2E-B migration и integration suites проверены пользователем; 2E-B не применялась к Neon / Production. Production migration history остаётся на baseline 2A–2D: 6 migration rows (initial + пять persistence migrations); данные заявки №853933 и 10 позиций подтверждены.

Интеграционный тест `GET /api/health > returns 503 when PostgreSQL cannot be reached` намеренно пишет `Database readiness check failed Error` в stderr. Это ожидаемый вывод теста, сам тест проходит успешно.

Маршруты production build в последнем выводе включали `/`, `/_not-found`, `/api/health`, `/api/orders/[number]`, `/apple-icon.png`, `/icon.svg`, `/robots.txt`, `/sitemap.xml`.

Recovery 2D включал исправление Prisma compound unique, переименование конфликтовавшего deferred constraint trigger, синхронизацию имени индекса и отдельную forward migration для устранения неоднозначности PL/pgSQL output-поля `supplierId`. Финальное подтверждение 2D: deploy обеих migrations успешен, PO generation integration tests 4/4, полный CI 112/112 до добавления 2E-A. После 2E-A пользователь подтвердил полный CI 120/120. Детали сохранены в `docs/RECOVERY-2D-MIGRATION.md`.

## 7. Git и текущее состояние веток

Основной remote называется **`cabinet`**; команды push/pull выполнять через `cabinet`, не менять без необходимости на `origin`.

- Основная ветка: `main`; upstream: `cabinet/main`.
- Production branch Vercel: `main`.
- Последний подтверждённый `cabinet/main` после merge PR #6: `eee9992` (`Merge pull request #6 from azheevA/feat/procurement-persistence`).
- Текущая рабочая ветка: **`feat/procurement-persistence`**.
- Ветка создана от актуальной локальной `main` после `git fetch cabinet` и `git pull --ff-only cabinet main`.
- При создании `feat/procurement-persistence` `git status -sb` показал чистую рабочую директорию.
- Последний подтверждённый functional commit на remote feature branch: `0d0e46d Add supplier receipts and purchase order events`; он был запушен в `cabinet/feat/procurement-persistence`. Handoff commit `5b47aa3` подтверждён локально, но его push не подтверждён. Предыдущий commit `7ae0fd1` был включён в `main` через PR #6 (merge `eee9992`).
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

24 декабря 2026 г. Preview deployment вернул Prisma `P2022` (`ColumnNotFound`) на `GET /api/orders/853933` в `prisma.order.findUnique()` для модели `Order`. Runtime Logs не раскрывают имя отсутствующей колонки. Это признак несовпадения Prisma schema и базы Preview; недостаточно данных, чтобы утверждать, что виновата только новая миграция 2E-B. Пользователь сообщил, что Preview `DATABASE_URL` и `DATABASE_URL_UNPOOLED` содержат прежние рабочие значения, но их endpoint / branch pairing не подтверждён. Секреты и полные connection strings не запрашивать.

Перед merge выполнить отдельную Preview-подготовку:

1. Создать изолированную Neon Preview branch от актуальной Production baseline `main` / Primary; не использовать Production branch как цель тестового деплоя.
2. Настроить Preview `DATABASE_URL` (pooled) и `DATABASE_URL_UNPOOLED` (direct) на одну и ту же новую Preview branch; Production variables не менять.
3. Проверить соответствие endpoint/branch для обеих переменных без раскрытия credentials и убедиться, что ни одна Preview variable не указывает на Production.
4. Сверить `_prisma_migrations` и фактическую схему Preview с кодом feature branch; после прохождения локальных проверок применить все необходимые pending migrations только к изолированной Preview DB, включая `20261223120000_add_supplier_receipts_and_po_events` и `20261224120000_add_custom_authentication`, если пакет 2E-C к тому времени принят в feature branch.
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

**Подтверждённая проверка до текущего membership-fix:** полный локальный `bun run ci` прошёл: 116 unit + 31 integration + 15 E2E = **162/162**; Prisma generate, typecheck, lint и Next.js build — PASS. При ручной проверке приостановки участника подтверждено, что его прежняя сессия отзывается. Повторный login затем выявил дефект: API выдавало новую сессию пользователю с `memberships: []`. Подготовлен дополнительный fix: login отклоняет учётные записи без активного членства; перед созданием сессии memberships перепроверяются под блокировками строк Organization; ранее выданные сессии без активных memberships отзываются и больше не дают `authenticated: true`. Добавлены регрессионные unit tests. **Этот дополнительный fix ещё должен пройти пользовательский `bun run ci`; 162/162 относится к состоянию до него.**

Ограничения первой версии: нет email verification, SMTP/email sender, self-service email recovery, MFA или OAuth/SSO. Приглашения и reset links передаются вручную по защищённому каналу; регистрация только по приглашению. Подробности и порядок проверки — `docs/CUSTOM-AUTHENTICATION.md`.

- Публичные procurement write API отсутствуют; persistent procurement helpers нельзя экспонировать пользователю до готовой server-side authz boundary и отдельного этапа 2E-D.
- `Organization.isDemo` — только флаг; текущие SQL-функции/триггеры не являются полноценной политикой запрета коммерческих операций для demo tenant.
- `SupplierPurchaseOrder` и `SupplierPurchaseOrderItem` созданы миграцией 2D; генерация реализована как server-only helper над SQL-функцией. Публичного procurement route пока нет.
- Реальные Supplier / SupplierOffer / OfferRevision / ProcurementAllocation не загружаются из текущих training fixtures; демонстрационные offers, allocations, alternative requests и purchase-order drafts по-прежнему существуют только в React state.
- Receipts и PO events имеют persistent schema / SQL lifecycle, но пока не подключены к пользовательскому UI через защищённые API.
- UI и серверные операции ещё не подключены к новым коммерческим DB-моделям.
- Пакет 2C применён пользователем и прошёл полный CI (96/96); commit `90015fa`.
- Пакет 2D применён к локальной PostgreSQL, обе миграции завершены, CI 112/112 на этой точке; commit `a208dbb`. После 2E-A CI стал 120/120; после 2E-B — 139/139, commit `0d0e46d`. История recovery 2D описана в `docs/RECOVERY-2D-MIGRATION.md`.
- Новые migrations сначала проверять локально. 2E-B и последующие migrations не запускать на Neon / Production без review, отдельной rehearsal и явного согласования. Production сейчас подтверждён только до 2D; не повторять уже применённые миграции 2A–2D.
- При расхождении документации источником истины считать текущую Prisma schema, SQL migration и фактический вывод тестов.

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

`feat/procurement-persistence`. Последний подтверждённый functional commit — `0d0e46d` (`Add supplier receipts and purchase order events`) опубликован в `cabinet/feat/procurement-persistence`. Handoff update был отдельно зафиксирован локальным коммитом `5b47aa3`; факт его push в remote не подтверждён в этой сессии. Source ZIP, на котором подготовлен текущий пакет, включает handoff commit `5b47aa3`. Перед применением patch проверить `git status -sb`, `git log -3 --oneline` и upstream; не перезаписывать рабочие изменения.

### Статус persistence

- Этап 1 — разделение числового UI ID и UUID `OrderItem`: PATCH применён пользователем, полный CI прошёл.
- Этап 2A — `Organization`, `Supplier`, `Order.organizationId`: миграция `20261221183000_add_organizations_and_suppliers` применена пользователем к локальной PostgreSQL; полный `bun run ci` прошёл (64 unit + 6 integration + 15 E2E = 85 тестов).
- Этап 2B — `ProcurementRequest` / `ProcurementRequestItem`: миграция `20261221190000_add_procurement_requests` применена пользователем к локальной PostgreSQL; seed выполнен, полный `bun run ci` прошёл (69 unit + 6 integration + 15 E2E = 90 тестов). Commit: `fdbcefb`.
- Этап 2C — `SupplierOffer`, `OfferRevision`, `ProcurementAllocation`: миграция применена пользователем, seed выполнен, полный CI прошёл (75 unit + 6 integration + 15 E2E = 96); commit `90015fa`.
- Этап 2D — `SupplierPurchaseOrder`, `SupplierPurchaseOrderItem` и атомарная SQL-генерация. Миграции `20261221200000_add_supplier_purchase_orders` и `20261221201000_fix_supplier_purchase_order_generation_ambiguity` применены к локальной PostgreSQL. Полный CI прошёл: 87 unit + 10 integration + 15 E2E = 112; commit `a208dbb`.

### Следующие этапы

1. 2E-A: завершён и подтверждён пользователем полным локальным CI 120/120. Восемь multi-session / fault-injection tests описаны в `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.
2. 2E-B: завершён локально и опубликован в `cabinet/feat/procurement-persistence`; полный локальный CI 139/139, commit `0d0e46d`. Миграция receipts/events не применялась к Neon / Production.
3. **2E-C — собственная аутентификация и авторизация (реализована локально; membership-fix ожидает полного CI):** migration применена только к `localhost:5734`, Prisma Client сгенерирован, локальный OWNER создан, базовый полный CI прошёл 162/162. После ручной проверки suspension выявлен и исправляется дефект повторного входа пользователя без активного членства. Применить дополнительный patch, выполнить полный `bun run ci` (включая новые регрессионные тесты) и повторить сценарий: suspended-only user получает 401 при login, cookie/session не создаются; `/api/auth/session` отвечает `authenticated: false`; защищённый `/api/auth/memberships` отвечает 401. Не менять Neon / Preview / Production. Ограничения первой версии (нет email verification, email delivery, MFA, OAuth/SSO и self-service email recovery) описаны в `docs/CUSTOM-AUTHENTICATION.md`. Публичное demo остаётся только read-only для заявки №853933.
4. 2E-D — защищённые CRUD/read APIs для suppliers/offers/revisions/allocations/orders/receipts/discrepancies/events с обязательными tenant membership и capability checks на каждом запросе. `server-only`, скрытие кнопок в UI и opaque `actorReference` сами по себе не являются authorization boundary.
5. 2F — подключить Procurement Workspace к persistent API вместо React demo state только после завершения 2E-C/2E-D, audit и concurrency tests; training fixtures не импортировать в коммерческие таблицы.
6. **Перед merge в `main`:** выполнить отложенную Preview DB alignment задачу из раздела 8 (отдельная Neon Preview branch, обе Preview connection variables на один branch, проверка migration history, apply pending migrations только в Preview, redeploy и smoke tests). До этого Preview env и удалённые БД не менять.
7. Перед Production release: отдельная migration rehearsal / backup review, permissions review и явное согласование. Не применять 2E-B и последующие migrations к Production автоматически.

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
- Procurement Workspace всё ещё является demo UI: коммерческие DB-модели не подключены к защищённому persistent API. После финального CI и проверки membership-fix этап 2E-D должен реализовать protected APIs перед подключением UI.
- Этап 2E-B завершён и прошёл полный локальный CI 139/139; commit `0d0e46d` находится на удалённой feature-ветке. Его migration не применялась к Neon / Production.
- Vercel Preview 24 декабря 2026 г. возвращал Prisma P2022 (`ColumnNotFound`) на `/api/orders/853933`, модель `Order`. Причина требует проверки Preview DB; исправление намеренно отложено до подготовки merge в `main`.


## 15. Последнее состояние handoff

- Последний подтверждённый functional feature commit: `0d0e46d` (`Add supplier receipts and purchase order events`) на `feat/procurement-persistence`; он успешно запушен в `cabinet/feat/procurement-persistence`. Handoff commit `5b47aa3` подтверждён локально, но его push в remote не подтверждён.
- Последний известный Production `main` merge commit: `eee9992` (PR #6, включает предыдущие этапы до 2E-B). Этап 2E-B ещё не в `main` и не в Production.
- Этапы 1 и 2A–2D применены локально. Persistence migrations 2A–2D также применены к Neon Production Primary `main`; шесть migration rows успешны, заявка №853933 и 10 позиций сохранены. Пользователь подтвердил восстановление Vercel Production.
- 2E-A подтверждён полным CI 120/120. См. `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.
- 2E-B завершён локально: migration / Prisma schema / receipt lifecycle / append-only events; полный `bun run ci` — 97 unit + 27 integration + 15 E2E = 139/139; typecheck, lint, Prisma generate и Next.js build — PASS. Новая migration проверена локально и не применялась к Neon.
- 2E-C: `20261224120000_add_custom_authentication` применена локально; собственные auth/session/policy services, initial-owner CLI, UI и tests работают локально. Пользователь подтвердил Prisma generate, локальный migration deploy, initial-owner bootstrap и базовый полный CI 162/162.
- В ручном тесте suspension обнаружено, что повторный login пользователя с нулём активных memberships ошибочно создавал аутентифицированную сессию. Дополнительный membership-fix подготовлен отдельным patch; он добавляет проверку членства при login и в session resolution, отзывает legacy сессии без активных memberships и добавляет регрессионные unit tests. **Полный CI после этого fix ещё не подтверждён.** Применять migration повторно не нужно.
- В 2E-C нет Better Auth/Auth.js; используются собственные scrypt password hashes, DB-backed opaque sessions, invitations, memberships, roles/capabilities, CSRF, login throttling и audit. Ограничения первой версии: нет email verification/delivery, self-service email recovery, MFA, OAuth/SSO.
- Затем 2E-D protected APIs и 2F подключение UI к persistent API.
- **Preview DB alignment отложен до подготовки merge в `main`.** Preview deployment возвращал P2022 (`ColumnNotFound`) на `Order` / `/api/orders/853933`; до merge нужно создать изолированную Neon Preview branch, настроить обе Preview DB variables на один Preview endpoint, сверить migration history, применить pending migrations только туда, redeploy и выполнить smoke tests. До этого не менять Preview / Production env и не запускать удалённые migrations.
- Не повторять migrations 2A–2D на Production. Migration 2E-B и последующие не применять к Production без отдельного review, rehearsal / backup review и явного согласования.
