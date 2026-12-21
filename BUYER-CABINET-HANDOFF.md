# Buyer Cabinet — Handoff

**Дата обновления:** 21 декабря 2026 г.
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

Этапы 1, 2A, 2B, 2C и 2D применены пользователем к локальной PostgreSQL. Этапы 2B, 2C и 2D зафиксированы соответственно в commits `fdbcefb`, `90015fa` и `a208dbb` (`Add persistent supplier purchase order generation`). Последний подтверждённый полный локальный `bun run ci` после 2D: 87 unit + 10 integration + 15 E2E = 112 тестов; Prisma generate, TypeScript, ESLint и Next.js production build завершились успешно. Миграции 2D `20261221200000_add_supplier_purchase_orders` и `20261221201000_fix_supplier_purchase_order_generation_ambiguity` применены к локальной PostgreSQL `localhost:5734`. В ходе recovery были исправлены Prisma compound unique, конфликт имён CHECK/constraint trigger и неоднозначность `supplierId` в PL/pgSQL; последняя устранена отдельной forward migration. Все ошибки 2D закрыты локальным CI. Persistence-миграции 2A–2D в Neon/Production не запускались.

Пакет 2E-A подготовлен отдельным patch: восемь дополнительных PostgreSQL multi-session / fault-injection integration tests для конкурентной генерации, allocations, generation-vs-allocation, offer revision-vs-allocation и withdrawal-vs-allocation. Пакет ещё не применён пользователем и не подтверждён локальным CI; ожидаемый полный набор после применения — 87 unit + 18 integration + 15 E2E = 120 тестов. Подробности и ограничения очистки committed test fixtures описаны в `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.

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
- `SupplierPurchaseOrder` и `SupplierPurchaseOrderItem` — постоянный заказ поставщику и неизменяемые снимки его строк (пакет 2D; миграции применены локально).

Основные enum: `PaymentStatus`, `ProcessingStatus`, `ItemStatus`, `ProcurementRequestStatus`, `SupplierOfferStatus`, `OfferCompatibility`, `SupplierPurchaseOrderStatus`.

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

В составе этапа 2D добавлены Prisma-модели, SQL migrations, migration-contract tests, PostgreSQL integration tests и server-only helper без публичного API route; обе миграции применены к локальной БД. DB integration test подключается только к локальному `localhost/127.0.0.1:5734/buyer_cabinet`, создаёт fixture внутри транзакции и откатывает её; к Neon/Production он не подключается. GitHub Actions поднимает PostgreSQL 18 service и применяет миграции перед CI. Локальный интеграционный тест включается только при точном совпадении host, port и database; в остальных случаях он пропускается. Helper нельзя вызывать до реализации аутентификации и проверки права пользователя на переданный `organizationId`.

### Что ещё не персистентно

Предложения/редакции/распределения пока не управляются из Procurement Workspace через persistent API; UI по-прежнему использует React state и training fixtures. Публичные write API, авторизация, роли, аудит действий пользователя и подключение интерфейса к persistent-моделям остаются отдельными этапами.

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

Последний подтверждённый пользователем полный локальный `bun run ci` после 2D:

| Проверка | Результат |
|---|---:|
| Unit | 87 passed |
| Integration | 10 passed |
| Playwright E2E | 15 passed |
| Всего автоматизированных тестов | **112 passed** |
| Prisma generate | PASS |
| TypeScript (`tsc --noEmit`) | PASS |
| ESLint (`--max-warnings=0`) | PASS |
| Next.js 16.5.1 production build | PASS |

Миграции 2A–2D успешно применены пользователем к локальной PostgreSQL `localhost:5734`; seed 2B и 2C выполнены успешно. Для 2D seed не требовался. Forward migration `20261221201000_fix_supplier_purchase_order_generation_ambiguity` также применена. Production/Neon migrations для persistence-этапов не выполнялись.

Интеграционный тест `GET /api/health > returns 503 when PostgreSQL cannot be reached` намеренно пишет `Database readiness check failed Error` в stderr. Это ожидаемый вывод теста, сам тест проходит успешно.

Маршруты production build в последнем выводе включали `/`, `/_not-found`, `/api/health`, `/api/orders/[number]`, `/apple-icon.png`, `/icon.svg`, `/robots.txt`, `/sitemap.xml`.

Recovery 2D включал исправление Prisma compound unique, переименование конфликтовавшего deferred constraint trigger, синхронизацию имени индекса и отдельную forward migration для устранения неоднозначности PL/pgSQL output-поля `supplierId`. Финальное подтверждение: deploy обеих 2D migrations успешен, PO generation integration tests 4/4, полный CI 112/112. Детали сохранены в `docs/RECOVERY-2D-MIGRATION.md`.

## 7. Git и текущее состояние веток

Основной remote называется **`cabinet`**; команды push/pull выполнять через `cabinet`, не менять без необходимости на `origin`.

- Основная ветка: `main`; upstream: `cabinet/main`.
- Production branch Vercel: `main`.
- Последний известный обновлённый `cabinet/main` HEAD перед созданием новой feature-ветки: `01785a4`.
- Текущая рабочая ветка: **`feat/procurement-persistence`**.
- Ветка создана от актуальной локальной `main` после `git fetch cabinet` и `git pull --ff-only cabinet main`.
- При создании `feat/procurement-persistence` `git status -sb` показал чистую рабочую директорию.
- Последний подтверждённый локальный commit в feature branch после этапа 2D: `a208dbb Add persistent supplier purchase order generation`.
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

### Neon

- Neon project/card: `buyer-cabinet-prod`.
- Database: `neondb`.
- Region: `eu-central-1`.
- Neon integration подключена к Vercel project `buyer-cabinet`.
- Vercel env list ранее показывал `DATABASE_URL` и `DATABASE_URL_UNPOOLED` в Preview и Production; фактические values скрыты как Secret.

**Никогда не запрашивать и не публиковать реальные connection strings, пароли, Vercel OIDC tokens или содержимое `.env` / `.env.local`.** Для диагностик достаточно имён переменных и hostname без credentials.

### Production DB — ранее выполнено

1. В Neon создана схема через `bun run db:deploy`, применена миграция `20261220165000_init`.
2. `bunx prisma migrate status` показал `Database schema is up to date!` на Neon.
3. Выполнен seed в Neon, успешно выведено `Seeded demo order 853933 (10 rows)`.
4. Во время ручного запуска из PowerShell прямой Neon URL временно задавался в `DATABASE_URL_UNPOOLED`; для seed `DATABASE_URL` временно копировался из direct URL. После этого переменные были удалены из текущей PowerShell-сессии.
5. Проверка после очистки переменных подтвердила, что локальная Prisma снова использует `localhost:5734`.

Текущий seed защищён `prisma/seed-safety.ts`, блокирует Production/Vercel и удалённые БД без точного подтверждения, а данные заявки и связанные позиции синхронизирует транзакционно через upsert. Существующие позиции с теми же `(orderId, position)` сохраняют UUID. Не запускать seed против Production.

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

### Текущие ограничения

- Аутентификация, пользователи, membership и роли ещё не реализованы.
- Публичные write API для закупок отсутствуют.
- В схеме пока нет `User`, `OrganizationMembership` или audit/event log; membership/roles и запись актора для смены статусов не реализованы.
- `Organization.isDemo` — только флаг; текущие SQL-функции/триггеры не следует считать полноценной политикой запрета коммерческих операций для demo tenant.
- `SupplierPurchaseOrder` и `SupplierPurchaseOrderItem` созданы миграцией 2D и доступны в локальной PostgreSQL. Генерация реализована как server-only helper над SQL-функцией; публичного procurement route пока нет.
- Реальные Supplier / SupplierOffer / OfferRevision / ProcurementAllocation не загружаются из текущих training fixtures; демонстрационные offers, allocations, alternative requests и purchase-order drafts по-прежнему существуют только в React state.
- UI и серверные операции ещё не подключены к новым коммерческим DB-моделям.
- Пакет 2C применён пользователем и прошёл полный CI (96/96); commit `90015fa`.
- Пакет 2D применён к локальной PostgreSQL, обе миграции завершены, полный CI прошёл (112/112); commit `a208dbb`. История восстановления описана в `docs/RECOVERY-2D-MIGRATION.md`.
- Миграции и CI выполняются локально. Не запускать новые миграции на Neon / Production без отдельного согласования.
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

`feat/procurement-persistence`. Последний подтверждённый commit — `a208dbb`. Перед локальными изменениями проверять `git status -sb`, `git log -3 --oneline` и upstream.

### Статус persistence

- Этап 1 — разделение числового UI ID и UUID `OrderItem`: PATCH применён пользователем, полный CI прошёл.
- Этап 2A — `Organization`, `Supplier`, `Order.organizationId`: миграция `20261221183000_add_organizations_and_suppliers` применена пользователем к локальной PostgreSQL; полный `bun run ci` прошёл (64 unit + 6 integration + 15 E2E = 85 тестов).
- Этап 2B — `ProcurementRequest` / `ProcurementRequestItem`: миграция `20261221190000_add_procurement_requests` применена пользователем к локальной PostgreSQL; seed выполнен, полный `bun run ci` прошёл (69 unit + 6 integration + 15 E2E = 90 тестов). Commit: `fdbcefb`.
- Этап 2C — `SupplierOffer`, `OfferRevision`, `ProcurementAllocation`: миграция применена пользователем, seed выполнен, полный CI прошёл (75 unit + 6 integration + 15 E2E = 96); commit `90015fa`.
- Этап 2D — `SupplierPurchaseOrder`, `SupplierPurchaseOrderItem` и атомарная SQL-генерация. Миграции `20261221200000_add_supplier_purchase_orders` и `20261221201000_fix_supplier_purchase_order_generation_ambiguity` применены к локальной PostgreSQL. Полный CI прошёл: 87 unit + 10 integration + 15 E2E = 112; commit `a208dbb`.

### Следующие этапы

1. 2E-A: подготовлены восемь PostgreSQL multi-session / fault-injection integration tests на независимых соединениях. PATCH ещё не применён и тесты не подтверждены локальным CI. Сценарии: две генерации одного цикла; конкурирующие allocation; обе очередности allocation-vs-generation; revision-vs-allocation; обе очередности withdrawal-vs-allocation; rollback после fault injection. См. `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.
2. 2E-B: уточнить жизненный цикл PO. Добавить аудит переходов (actor, from/to, reason, timestamp, correlation/request ID); определить отмену и повторное оформление; добавить модель receipts/deliveries прежде чем разрешать `PARTIALLY_FULFILLED` / `FULFILLED` в реальной работе.
3. 2E-C: выбрать провайдера аутентификации, спроектировать User + OrganizationMembership и минимальные роли/permissions. Организационный контекст получать только из проверенной server session и membership, не из client-supplied `organizationId`.
4. 2E-D: реализовать защищённые CRUD/read API для suppliers/offers/revisions/allocations/orders, проверяя tenant membership и capability на каждом запросе. `server-only` helper сам по себе не является authorization boundary.
5. 2F: подключить Procurement Workspace к persistent API вместо React demo state только после готовой auth, tenant authorization, audit и concurrency tests; не импортировать training fixtures в коммерческие таблицы.
6. Перед Production: отдельная Preview-проверка, review миграций/permissions и явное согласование; persistence migrations пока только локальные.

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
- Пакет 2D успешно применён к локальной БД; после нескольких корректирующих итераций миграции выполнены, PostgreSQL generation integration tests прошли 4/4, полный CI прошёл 112/112. Последний commit — `a208dbb`.
- Procurement Workspace всё ещё является demo UI: коммерческие DB-модели не подключены к публичному persistent API; аутентификация и tenant authorization должны предшествовать такому подключению.


## 15. Последнее состояние handoff

- Последний подтверждённый пользовательский commit: `a208dbb` (`Add persistent supplier purchase order generation`) на ветке `feat/procurement-persistence`.
- Этапы 1, 2A, 2B, 2C и 2D подтверждены локальным применением; полный CI после 2D — 112/112.
- Пакет 2E-A подготовлен: добавлены восемь PostgreSQL multi-session / fault-injection integration tests; пользовательский запуск ещё не выполнен. Ожидаемый набор после применения — 120 тестов. См. `docs/PROCUREMENT-2E-A-CONCURRENCY.md`.
- Следующие этапы 2E-B/2E-C/2E-D — жизненный цикл PO и audit, authentication/membership, затем protected API с tenant authorization.
- Ни одна persistence-миграция 2A–2D не должна запускаться на Neon / Production без отдельного согласования.
