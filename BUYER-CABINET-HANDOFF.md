# Buyer Cabinet — Handoff

**Дата:** 21 декабря 2026 г.
**Проект:** Buyer Cabinet — тестовое задание «Личный кабинет покупателя»
**GitHub:** https://github.com/azheevA/cabinet
**Production:** https://buyer-cabinet-five.vercel.app/
**Vercel project:** `azheevas-projects/buyer-cabinet`
**Neon project:** `buyer-cabinet-prod`

---

## 1. Текущий статус

Публичный production deployment успешно опубликован на Vercel. Приложение подключено к отдельной production-базе Neon, миграция применена, демонстрационная заявка №853933 загружена.

Подтверждённые проверки production:

| Проверка                          | Результат                                                        |
| --------------------------------- | ---------------------------------------------------------------- |
| Главная страница `/`              | HTTP 200 (проверено через `curl.exe`)                            |
| `/api/health`                     | HTTP 200; JSON содержит `status: ok`, `databaseConfigured: true` |
| `/api/orders/853933`              | HTTP 200; заявка получена из подключённой БД                     |
| Количество позиций                | 10                                                               |
| Подобрано                         | 9 из 10                                                          |
| Сумма                             | `13178600` копеек = 131 786 ₽                                    |
| PDF `/materials/invoice-demo.pdf` | HTTP 200, `application/pdf`                                      |
| Vercel deployment                 | `Ready`, Production                                              |
| Prisma migration status на Neon   | `Database schema is up to date!`                                 |

Первоначально основной домен и API возвращали Vercel 404. Причина была в настройках деплоя/фреймворка. После выбора Framework Preset `Next.js` и настройки установки Bun приложение стало отображаться. При последующей проверке первый запрос главной страницы ещё вернул 404, но повторная проверка `curl.exe` подтвердила HTTP 200. Считать текущую production-версию работающей можно; при следующих проверках ориентироваться на актуальные HTTP-результаты.

**Production URL для демонстрации:** https://buyer-cabinet-five.vercel.app/

## 2. Требования тестового задания

Кабинет демонстрирует учебную заявку №853933:

- 10 товарных позиций;
- 9 подобраны, 1 ожидает подбора;
- сумма учитывает только 9 подобранных позиций: 131 786 ₽;
- отображаются исходное наименование клиента и предложение поставщика;
- количество, единица измерения, цена, сумма и срок отгрузки (если известен);
- учебный счёт PDF доступен для скачивания и явно помечен как документ, не предназначенный для реальной оплаты;
- статусы обработки заявки и оплаты независимы;
- демонстрационные переключатели меняют состояние только в текущем интерфейсе, не сохраняют изменения в БД и не отправляют данные компании;
- демо открывается публично без авторизации.

## 3. Стек и архитектура

- Next.js 16.5.1, App Router, React 19.3.1, TypeScript 5.9.3.
- Bun; `bun.lock` зафиксирован в репозитории.
- FSD-структура: `src/_pages`, `src/widgets`, `src/features`, `src/entities`, `src/shared`; `app/` содержит Next routes/layout/API.
- Tailwind CSS 4.1.18, собственные UI-компоненты, lucide-react.
- TanStack Query 5.90.11.
- PostgreSQL 18 Alpine локально; Neon PostgreSQL в production.
- Prisma ORM 7.10.1, `@prisma/adapter-pg` для локального PostgreSQL и `@prisma/adapter-neon` для Neon.
- Vitest 4.0.15; Playwright 1.60.0.
- GitHub Actions CI; Vercel deployment.

### Основные файлы

- `app/` — Next App Router, страницы и API Route Handlers.
- `app/api/health/route.ts` — health endpoint.
- `app/api/orders/[number]/route.ts` — API получения заявки.
- `src/entities/order/api/get-order.ts` — загрузка заявки; при настроенном `DATABASE_URL` работает с Prisma, при `USE_DEMO_DATA=true` или отсутствии DB URL использует demo fixture.
- `src/entities/order/model/demo-order.json` — источник демонстрационных данных.
- `src/shared/lib/db/prisma.ts` — singleton Prisma Client и выбор адаптера по hostname (`*.neon.tech` → Neon Adapter, иначе PostgreSQL Adapter).
- `prisma/schema.prisma` — модели БД; генератор `prisma-client`, output `src/shared/lib/db/generated`.
- `prisma7.config.ts` — конфигурация Prisma 7, schema, migrations, seed и datasource URL.
- `prisma/migrations/20261220165000_init/` — начальная миграция.
- `prisma/seed.ts` — загрузка учебной заявки №853933.
- `public/materials/invoice-demo.pdf` — учебный PDF-счёт.
- `tests/unit/`, `tests/integration/`, `tests/e2e/` — автоматические тесты.
- `.github/workflows/ci.yml` — CI workflow.

### Prisma 7

`prisma7.config.ts` загружает локальный `.env` через `dotenv/config`. URL для миграций читается из `DATABASE_URL_UNPOOLED`. Runtime Prisma Client получает `DATABASE_URL` и создаёт `PrismaNeon`, если hostname заканчивается на `.neon.tech`, иначе `PrismaPg`.

В `schema.prisma` datasource содержит только `provider = "postgresql"`; URL вынесен в `prisma7.config.ts`. Генерируемый клиент импортируется из `src/shared/lib/db/generated`.

## 4. Локальная разработка

Рабочая папка Windows:

`C:\Users\sumi4ka\Desktop\projects\cabinet`

Локальная PostgreSQL:

- Docker image: `postgres:18-alpine`;
- container: `buyer-cabinet-db`;
- host bind: `127.0.0.1:5734` → container `5432`;
- Docker volume: `buyer_cabinet_pg`;
- healthcheck ранее подтверждал `healthy`.

Локальные `DATABASE_URL` и `DATABASE_URL_UNPOOLED` должны указывать на `localhost:5734`. `POSTGRES_PORT=5734`.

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

## 5. Тесты и CI

На локальной машине после перехода на Prisma 7.10.1 прошёл полный CI:

- Unit: 12/12;
- Integration: 2/2;
- Playwright E2E: 9/9;
- всего 23 теста;
- TypeScript: PASS;
- ESLint: PASS;
- Next production build: PASS;
- Prisma generate: PASS;
- `prisma migrate dev`: схема синхронизирована;
- `prisma db seed`: `Seeded demo order 853933 (10 rows)`.

После PR обновления Prisma GitHub Actions также прошёл успешно: в PR было 2 successful checks. Workflow закреплён на `ubuntu-24.04`, Bun `1.3.14`; в CI заданы локальные test/demo URLs через порт `5734`, `USE_DEMO_DATA=true`.

## 6. Git и последние изменения

Основной remote используется с именем **`cabinet`**; команды push/pull выполнять через `cabinet`, не менять без необходимости на `origin`.

Основная ветка: `main`; upstream: `cabinet/main`.

Ключевые коммиты:

- `3df0e4f` — `feat(ui): polish buyer cabinet responsive experience`;
- `0e91ef7` — `chore(dev): make PostgreSQL host port configurable`;
- `da3e218` — `chore(db): upgrade to Prisma 7.10.1`;
- `617247e` — `ci: configure Prisma 7 database environment`;
- `4b0ac0c` — merge PR #1 (`chore/prisma-7-upgrade`) в `main`;
- `ba99751` — `chore(deploy): trigger initial Vercel deployment` (push в `main`, запустивший первый Vercel build после подключения GitHub).

PR #1 успешно слит. В локальной истории после обновления `main` был merge commit `4b0ac0c`; production deployment указывает source commit `ba99751`.

На последней известной проверке `git status --short` показывал только неотслеживаемый файл `buyer-cabinet-source.zip`. **Не добавлять этот архив в Git.** Перед новой работой перепроверить `git status` и текущий HEAD.

## 7. Vercel и Neon

### Vercel

- Team/scope: `azheevas-projects`.
- Project: `buyer-cabinet`.
- Repository: `azheevA/cabinet`.
- Production branch: `main`.
- Framework Preset: `Next.js`.
- Root Directory: `./`.
- Install: Bun; пользователь выставлял `bun install --frozen-lockfile` (либо оставлял автоопределение, если Override выключен).
- Build: `bun run build` (проектный script генерирует Prisma Client, затем запускает `next build`).
- Node.js Version: `24.x`.
- Production domain: `buyer-cabinet-five.vercel.app`.

Vercel CLI local link создан; `.vercel/` и `.env.local` должны быть в `.gitignore`. `.env.local` содержит Vercel OIDC token — никогда не выводить, не коммитить и не отправлять.

### Neon

- Neon project/card: `buyer-cabinet-prod`.
- Database: `neondb`.
- Region: `eu-central-1`.
- Direct hostname (без секретов): `ep-hidden-haze-bhkl3cmk.c-10.eu-central-1.aws.neon.tech`.
- Pooled hostname: `ep-hidden-haze-bhkl3cmk-pooler.c-10.eu-central-1.aws.neon.tech`.
- Neon интеграция подключена к Vercel project `buyer-cabinet`.
- Vercel env list показывал `DATABASE_URL` и `DATABASE_URL_UNPOOLED` в Preview и Production, а также дополнительные переменные Neon/Postgres. Values были скрыты как Secret; оставлять Sensitive включённым.

**Никогда не запрашивать и не публиковать реальные connection strings, пароли, Vercel OIDC tokens или содержимое `.env` / `.env.local`.** Для диагностик достаточно имён переменных и hostname без credentials.

### Production DB — уже выполнено

1. В Neon создана схема через `bun run db:deploy`, применена миграция `20261220165000_init`.
2. `bunx prisma migrate status` показал `Database schema is up to date!` на Neon.
3. Выполнен seed в Neon, успешно выведено `Seeded demo order 853933 (10 rows)`.
4. Во время ручного запуска из PowerShell прямой Neon URL временно задавался в `DATABASE_URL_UNPOOLED`; для seed `DATABASE_URL` временно копировался из direct URL. После этого переменные были удалены из текущей PowerShell-сессии.
5. Проверка после очистки переменных подтвердила, что локальная Prisma снова использует `localhost:5734`.

Текущий seed защищён `prisma/seed-safety.ts`, блокирует Production/Vercel и удалённые БД без точного подтверждения, а данные заявки и связанные позиции синхронизирует транзакционно через upsert. Существующие позиции с теми же `(orderId, position)` сохраняют UUID. Не запускать seed против Production.

## 8. Production smoke tests — подтверждено

Использовать:

```powershell
$base = "https://buyer-cabinet-five.vercel.app"

curl.exe -sS -o NUL -w "HOME HTTP: %{http_code}`n" $base
Invoke-RestMethod "$base/api/health" | ConvertTo-Json -Depth 5
$order = Invoke-RestMethod "$base/api/orders/853933"
$order | Select-Object number, paymentStatus, processingStatus, processedCount, totalCount, totalKopecks | Format-List
"Items count: $($order.items.Count)"
$pdf = Invoke-WebRequest "$base/materials/invoice-demo.pdf" -Method Head -UseBasicParsing
"PDF HTTP: $($pdf.StatusCode)"
"PDF Content-Type: $($pdf.Headers['Content-Type'])"
```

Последние фактические результаты:

- `curl.exe` главной страницы: HTTP 200 (после того как ранее один запрос дал 404);
- health: `{ "status": "ok", "databaseConfigured": true }`;
- order: `number=853933`, `paymentStatus=unpaid`, `processingStatus=MATCHING`, `processedCount=9`, `totalCount=10`, `totalKopecks=13178600`;
- items count: 10;
- PDF: HTTP 200, `application/pdf`.

## 9. GitNexus / архитектурный аудит

Пользователь спрашивал про `git architecture`. Команда `git-architecture` не найдена; стандартный Git не имеет встроенной команды с таким именем. В качестве возможного инструмента был предложен GitNexus и команда:

```powershell
npx gitnexus analyze --index-only
```

**Пока нет подтверждения, что GitNexus установлен или запускался.** Пользователь ещё не прислал результат этой команды. Если решено использовать GitNexus, сначала выполнить его анализ в корне репозитория и проверить `git status`, не добавляя автоматически сгенерированные файлы без ревью.

## 10. Что осталось сделать — приоритеты

### P0 — сохранить и проверить стабильность production

- Ещё раз проверить главную страницу и API по production URL после последнего deployment.
- Проверить мобильную версию в реальном браузере: нижнюю навигацию, карточки позиций, timeline, читаемость и прокрутку.
- Проверить сценарий скачивания PDF из интерфейса.
- Убедиться, что демонстрационные переключатели не пишут изменения в production DB; по текущему UX они должны быть только client-side.

### P1 — архитектурный и технический аудит

- Проиндексировать репозиторий GitNexus (если применимо).
- Проверить FSD зависимости и границы слоёв (`app`, `_pages`, `widgets`, `features`, `entities`, `shared`).
- Проверить App Router, server/client boundaries, route handlers, ошибки и валидацию.
- Проверить Prisma 7 config, адаптеры, connection lifecycle/serverless и отсутствие случайного использования direct connection в runtime.
- Проверить, что generated Prisma Client не коммитится, но генерируется при CI и Vercel build.
- Проверить переменные окружения, секреты, `.gitignore`; не раскрывать значения секретов.
- Seed safety/идемпотентность уже усилены и проверены локально; при будущих изменениях сохранять запрет Production и проверку целевой БД.
- Проверить API health semantics: сейчас `databaseConfigured: true` подтверждает наличие URL, но не обязательно полноценную проверку доступности БД (уточнить реализацию).

### P2 — завершить материалы для работодателя

- Обновить README с публичной ссылкой, фактическим стеком Prisma 7/Neon/Vercel, командами запуска, Docker setup, тестами, архитектурой, ограничениями demo и AI usage.
- Убедиться, что описаны учебные данные, отсутствие реального платежа, отсутствие логина и то, что scenario controls не сохраняют состояние.
- Подготовить короткое сообщение работодателю с URL демо и GitHub repository.

## 11. Рабочие правила для следующего чата

- Отвечать пользователю на русском.
- Работать в PowerShell, давать команды для Windows и объяснять, в какой папке их запускать.
- Пользователь предпочитает крупные законченные пакеты, несколько осмысленных коммитов и полный `bun run ci` после крупных изменений.
- Не менять production без проверки цели подключения; различать локальный `localhost:5734`, Neon pooled и Neon direct.
- Перед опасной командой явно указывать, к какой базе она подключается. Не использовать `docker compose down -v`.
- Не просить присылать `.env`, `.env.local`, секреты, полный connection string или Vercel OIDC token.
- Не добавлять `buyer-cabinet-source.zip` в Git.
- Не деплоить изменения напрямую в `main` без тестирования/PR, если пользователь продолжает предпочитать отдельные PR.

**Текущая рекомендуемая задача:** применить и проверить Procurement Workspace patch (раздел 12) на Windows: полный `bun run ci`, coverage-отчёт, ручная проверка рабочего пространства и ширины 320 px. Не деплоить до получения результатов. Следующий продуктовый этап после проверки — спроектировать авторизацию/роли и серверное постоянное хранение предложений, решений покупателя и заказов поставщикам; текущий procurement-сценарий остаётся клиентской демонстрацией.

## 12. Procurement workspace — текущая демонстрационная вертикаль

В текущем исходном snapshot добавлен интерактивный раздел «Управление закупкой» (`src/widgets/procurement-workspace`). Он демонстрирует:

- несколько предложений для одной исходной позиции;
- сравнение поставщиков, цен, наличия, минимальной партии, срока и срока действия предложения;
- выбор по отдельным строкам и распределение количества одной строки между несколькими поставщиками;
- контроль минимальной партии, доступного остатка и непревышения исходного количества;
- запрос альтернативы и демонстрационный режим менеджера для добавления учебных предложений, в том числе к позиции №10, изначально ожидающей подбора;
- пересчёт стоимости выбранного количества и формирование сгруппированных черновиков заказов поставщикам.

**Ограничения обязательны для понимания:** это клиентская демонстрация в React state. Выборы, запросы альтернатив и черновики не сохраняются после перезагрузки, не вызывают API mutation и не меняют PostgreSQL/Neon. Менеджерский переключатель не является реальной ролью или авторизацией. Дополнительные поставщики, предложения, цены, остатки и сроки — явно помеченные искусственные учебные данные. Для исходных строк, где компания поставщика не названа, UI прямо сообщает, что поставщик неизвестен, и не объединяет такие строки в одного контрагента.

Платёжная карточка и PDF остаются учебными. Реальная production-версия закупок требует аутентификации, ролей, серверного хранения/валидации предложений и решений, аудита, версионирования коммерческих условий и транзакционного создания заказов поставщикам.

Перед применением изменений к текущей ветке запускать локально:

```powershell
bun run typecheck
bun run lint
bun run test:unit
bun run test:integration
bun run test:e2e
bun run build:next
```

Ожидаемое число в актуальной рабочей копии после добавления закупочного сценария: 54 unit, 6 integration и 14 E2E тестов. Это 74 теста; фактическое прохождение должно быть подтверждено на Windows/Bun перед коммитом и деплоем. Количество существующих unit-тестов в исходном ZIP может отставать от последнего коммита, поэтому ориентироваться на фактический вывод Vitest.
