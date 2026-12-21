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
- `src/entities/order/model/types.ts` — frontend-типы заказа; `OrderItem.id` сейчас числовой номер позиции.
- `src/entities/procurement/model/types.ts` — текущие frontend-типы закупочного демо.
- `src/entities/procurement/model/demo-offers.ts` — генерация учебных предложений и training suppliers.
- `src/entities/procurement/model/export-draft.ts` — CSV export черновиков заказов поставщикам.
- `src/widgets/procurement-workspace/ui/procurement-workspace.tsx` — UI закупочного пространства.
- `src/shared/lib/db/prisma.ts` — singleton Prisma Client и выбор адаптера по hostname (`*.neon.tech` → Neon Adapter, иначе PostgreSQL Adapter).
- `prisma/schema.prisma` — модели БД; генератор `prisma-client`, output `src/shared/lib/db/generated`.
- `prisma7.config.ts` — конфигурация Prisma 7, schema, migrations, seed и datasource URL.
- `prisma/migrations/20261220165000_init/` — единственная миграция на момент последней проверки.
- `prisma/seed.ts` — загрузка учебной заявки №853933.
- `prisma/seed-safety.ts` — защита seed от случайного запуска на Production/удалённой БД без подтверждения.
- `public/materials/invoice-demo.pdf` — учебный PDF-счёт.
- `public/og/buyer-cabinet.png` — OG image.
- `tests/unit/`, `tests/integration/`, `tests/e2e/` — автоматические тесты.
- `.github/workflows/ci.yml` — CI workflow.

## 4. Prisma, текущая схема БД и важная проблема ID

На момент аудита `prisma/schema.prisma` содержит четыре модели:

- `Order`;
- `Payer`;
- `Invoice`;
- `OrderItem`.

Также есть enum `PaymentStatus`, `ProcessingStatus`, `ItemStatus`.

`OrderItem` в PostgreSQL имеет:

- `id String @id @default(uuid())` — реальный UUID;
- `orderId String` — FK на `Order`;
- `position Int` — номер позиции в заказе;
- `@@unique([orderId, position])`.

**Критически важное несовпадение DB и UI:** в `src/entities/order/api/get-order.ts` при маппинге выполняется `id: item.position`. Таким образом настоящий `record.id` UUID теряется, а frontend получает числовой номер позиции. В `src/entities/order/model/types.ts` `OrderItem.id: number`. В закупочных типах `ProcurementItem.id: number`, `SupplierOffer.orderItemId: number`, и `demo-offers.ts` использует эти числовые ID.

Перед постоянным хранением закупок нужно исправить это без поломки UI:

- оставить существующий числовой `id`/`position` для отображаемого номера позиции, если это нужно текущим компонентам;
- добавить в API-модель поле вроде `databaseId: string`, содержащее UUID `record.id`;
- новые закупочные FK должны ссылаться на настоящий UUID `OrderItem.id` или на UUID новой `ProcurementRequestItem`;
- не использовать `position` как постоянный FK;
- не пересоздавать существующие OrderItem и не менять их UUID без отдельной миграционной необходимости.

### Prisma 7 configuration

`prisma7.config.ts` загружает локальный `.env` через `dotenv/config`. URL для миграций читается из `DATABASE_URL_UNPOOLED`. Runtime Prisma Client получает `DATABASE_URL` и создаёт `PrismaNeon`, если hostname заканчивается на `.neon.tech`, иначе `PrismaPg`.

В `schema.prisma` datasource содержит только `provider = "postgresql"`; URL вынесен в `prisma7.config.ts`. Генерируемый клиент импортируется из `src/shared/lib/db/generated`.

На последней проверке существовала только миграция `20261220165000_init`.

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

Последний полный локальный `bun run ci`, выполненный после исправления Production domain в SEO metadata, завершился успешно:

| Проверка                        |     Результат |
| ------------------------------- | ------------: |
| Unit                            |     60 passed |
| Integration                     |      6 passed |
| Playwright E2E                  |     15 passed |
| Всего автоматизированных тестов | **81 passed** |
| Prisma generate                 |          PASS |
| TypeScript (`tsc --noEmit`)     |          PASS |
| ESLint (`--max-warnings=0`)     |          PASS |
| Next.js 16.5.1 production build |          PASS |

Интеграционный тест `GET /api/health > returns 503 when PostgreSQL cannot be reached` намеренно пишет `Database readiness check failed Error` в stderr. Это ожидаемый вывод теста, сам тест проходит успешно.

Маршруты production build в последнем выводе включали `/`, `/_not-found`, `/api/health`, `/api/orders/[number]`, `/apple-icon.png`, `/icon.svg`, `/robots.txt`, `/sitemap.xml`.

При будущих изменениях ориентироваться на фактический вывод тестов, а не на устаревшие цифры из более ранних handoff.

## 7. Git и текущее состояние веток

Основной remote называется **`cabinet`**; команды push/pull выполнять через `cabinet`, не менять без необходимости на `origin`.

- Основная ветка: `main`; upstream: `cabinet/main`.
- Production branch Vercel: `main`.
- Последний известный обновлённый `cabinet/main` HEAD перед созданием новой feature-ветки: `01785a4`.
- Текущая рабочая ветка: **`feat/procurement-persistence`**.
- Ветка создана от актуальной локальной `main` после `git fetch cabinet` и `git pull --ff-only cabinet main`.
- При создании `feat/procurement-persistence` `git status -sb` показал чистую рабочую директорию.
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

### Текущая проблема идентификаторов

Frontend order model:

```ts
export interface OrderItem {
  id: number;
  // ...
}
```

`get-order.ts` сейчас отображает `record.position` как `id`, теряя UUID `record.id`. Procurement-типы используют `ProcurementItem.id: number` и `SupplierOffer.orderItemId: number`.

При переводе на постоянное хранение нужно сохранить номер позиции для UI, но передавать в backend UUID из БД. Предварительный вариант:

- `id: number` оставить для обратной совместимости UI / номера позиции на первом этапе;
- добавить `databaseId: string` с `record.id`;
- связи новых закупочных сущностей строить через UUID, а не через `position`;
- постепенно перевести `SupplierOffer` и allocation request payload на UUID.

### Предварительная целевая модель закупок (ещё НЕ реализована)

Обсуждалась такая модель:

- `Organization` — организация покупателя / tenant;
- `Supplier` — поставщик;
- `ProcurementRequest` — закупочный цикл, связанный с исходным `Order`;
- `ProcurementRequestItem` — отдельная закупаемая позиция, при необходимости связанная с исходным `OrderItem` через UUID;
- `SupplierOffer` — коммерческое предложение поставщика;
- `OfferRevision` — история условий и цен, новые условия не перезаписывают предыдущую ревизию;
- `ProcurementAllocation` — распределение количества по предложениям;
- `SupplierPurchaseOrder` — заказ поставщику;
- `SupplierPurchaseOrderItem` — immutable snapshot согласованной товарной позиции, цены и условий.

`Shipment`, `Receipt`, расширенные комментарии и `ProcurementEvent` рассматривать для последующих этапов. `ProcurementEvent` особенно полезен после внедрения пользователей/ролей, чтобы фиксировать достоверного автора события.

Это проектное направление, а не существующая реализация. Перед первой миграцией финально согласовать обязательность `Organization`/tenant isolation и способ привязки имеющегося демо-заказа к организации. В текущей схеме нет `User`, `Organization`, auth provider или настоящих ролей. Не добавлять публичные write API без авторизации и серверной проверки доступа.

### Ограничения первой версии

- Количество сейчас целочисленное: в `types.ts` применяется `Number.isSafeInteger`. Не вводить `Decimal` только на уровне Prisma, пока вся domain logic, UI, валидаторы и тесты не поддерживают дробные количества.
- Деньги сейчас хранятся и рассчитываются в целых копейках. Сохранить точность без float; перед выбором `Int` или `BigInt` для новых моделей определить максимальные бизнес-лимиты и стратегию сериализации.
- Каждое распределение должно ссылаться на предложение той же закупочной позиции.
- Сумма распределённых количеств не должна превышать заказанную потребность; available quantity и min order quantity должны проверяться сервером внутри транзакции с защитой от конкурентных обновлений.
- Создание заказов поставщикам должно быть атомарным и идемпотентным.
- Заказы поставщикам должны хранить snapshot цены/артикула/срока, не зависеть от будущего изменения `SupplierOffer`.
- Training supplier IDs и фиктивные данные из `demo-offers.ts` нельзя записывать в production как реальные предложения.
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

`feat/procurement-persistence`, создана от актуальной `main`; на момент создания рабочая директория была чистой. Кодовые изменения по persistence на этой ветке ещё не вносились.

### Ближайшая задача: первая итерация procurement data model

1. Проверить `git status -sb` и `git log -3 --oneline` перед продолжением.
2. Добавить в order mapping доступ к UUID `OrderItem.id`, не ломая числовой `id`/позицию в UI.
3. Финализировать схему `Organization`, `Supplier`, `ProcurementRequest`, `ProcurementRequestItem`, `SupplierOffer`, `OfferRevision`, `ProcurementAllocation`, `SupplierPurchaseOrder`, `SupplierPurchaseOrderItem`.
4. Продумать безопасную миграцию и backfill для уже существующей БД. Не создавать фиктивные данные поставщиков из training fixtures.
5. Добавить schema и миграцию сначала для локальной PostgreSQL `127.0.0.1:5734`.
6. Проверить `prisma generate`, `prisma migrate dev`, состояние существующих строк и полный `bun run ci`.
7. Отдельно разработать authentication/organization boundary до открытия публичных write endpoints.
8. Затем реализовать серверные операции и интегрировать Procurement Workspace с БД вместо React demo state.

**Никаких изменений Production DB или Production deployment до локальной миграции, успешного CI, Preview-проверки и явного решения о публикации.**

---

## 13. Ключевые подтверждённые результаты

- Production Buyer Cabinet работает на `https://buyer-cabinet-prisma-online.vercel.app/`.
- Основной Production SEO domain синхронизирован с этим URL.
- Favicon и OG image опубликованы; публичный OG PNG отвечает HTTP 200.
- Telegram social card после обновления кэша подтверждена пользователем как корректная.
- Procurement Workspace сейчас является клиентским demo, а не persistent procurement backend.
- Последний полный локальный CI: 60 unit + 6 integration + 15 E2E = 81 успешный тест; TypeScript, ESLint и Next production build также прошли.
- Следующая активная ветка разработки: `feat/procurement-persistence`.
