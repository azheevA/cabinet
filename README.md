# Кабинет покупателя

Fullstack-прототип кабинета покупателя на **одном Next.js App Router**. В проекте нет монорепозитория, отдельных workspace-пакетов и NestJS: UI, серверные Route Handlers, Prisma и доменная модель находятся в одном приложении.

## Стек

| Область | Технологии |
|---|---|
| Fullstack framework | Next.js 16 App Router, React 19, TypeScript |
| Архитектура frontend | Feature-Sliced Design: `app`, `pages`-композиция (`_pages`), `widgets`, `features`, `entities`, `shared` |
| Стилизация | Tailwind CSS 4 и собственный UI kit в `src/shared/ui` |
| Иконки | Lucide React |
| Клиентские запросы | TanStack React Query |
| Серверный API | Next.js Route Handlers (`app/api/**/route.ts`) |
| ORM / база данных | Prisma ORM 7.10.1, PostgreSQL 18, Neon PostgreSQL |
| Инструменты | Bun 1.3.14, Docker Compose |
| Проверки | TypeScript, ESLint, Vitest, Playwright / Chromium |
| CI/CD | GitHub Actions; production deployment может выполняться на Vercel или Docker-хостинге |

## Почему один Next.js

Тестовому заданию не требуется отдельный backend-сервис. Next.js App Router позволяет держать клиентские страницы и серверные HTTP endpoints в одном приложении. Route Handlers обрабатывают запросы, а Prisma выполняет серверные запросы к PostgreSQL. Это убирает сетевой hop между frontend и отдельным NestJS API, упрощает локальный запуск и публикацию, но сохраняет разделение UI и серверной логики по слоям.

Публичная демонстрация не зависит от доступности PostgreSQL: если `DATABASE_URL` не задан, endpoint отдаёт проверенные статические учебные данные. Если `DATABASE_URL` задан, заявка читается из PostgreSQL через Prisma. Переключатель `USE_DEMO_DATA=true` принудительно включает fixture-режим, он используется в CI.

## Структура проекта

```text
.
├── app/                                  # Next.js App Router и HTTP endpoints
│   ├── api/
│   │   ├── health/route.ts               # проверка доступности приложения
│   │   └── orders/[number]/route.ts      # GET заявки
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── src/
│   ├── _pages/buyer-cabinet/             # композиция страницы кабинета
│   ├── widgets/                          # крупные блоки интерфейса
│   ├── features/                         # действия и сценарии пользователя
│   ├── entities/order/                   # модель, типы, запросы и статусы заявки
│   └── shared/                           # UI kit, форматирование, Prisma, providers
├── prisma/
│   ├── migrations/                       # история схемы PostgreSQL
│   ├── schema.prisma
│   └── seed.ts                            # загрузка учебной заявки
├── public/materials/invoice-demo.pdf     # учебный PDF-счёт
├── docs/data/positions.csv               # исходные учебные строки
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── Dockerfile
├── docker-compose.yml
├── package.json
└── bun.lock
```

`app/` содержит только маршруты Next.js, layout и metadata. `_pages` используется как FSD-слой страниц и не конфликтует с зарезервированной директорией App Router `app/`. Бизнес-модель заявки расположена в `entities/order`, пользовательские действия — в `features`, композиции интерфейса — в `widgets`, общие компоненты — в `shared/ui`.

Решения по пользовательскому сценарию, адаптивности, индикации прогресса и доступности описаны в [`docs/UX-DECISIONS.md`](docs/UX-DECISIONS.md).

Серверный Prisma Client находится в `src/shared/lib/db/prisma.ts` и импортируется только серверным кодом. В браузерный bundle он не попадает.

## Требования

- Bun **1.3.14**
- Node.js **22+**
- Docker Desktop с Docker Compose (для PostgreSQL)
- Git

## Локальный запуск

### 1. Установить зависимости

В PowerShell или терминале из корня проекта:

```bash
bun install
```

Команда создаст `bun.lock` при первом запуске. Добавьте его в Git отдельным коммитом: lock-файл фиксирует версии разрешённых зависимостей для последующих установок и CI.

### 2. Настроить базу данных

Скопировать пример переменных окружения в корневой `.env`:

PowerShell:

```powershell
Copy-Item .env.example .env
```

macOS / Linux:

```bash
cp .env.example .env
```

Поднять PostgreSQL:

```bash
docker compose up -d db
```

Сгенерировать Prisma Client, применить миграцию и загрузить учебную заявку:

```bash
bun run db:generate
bun run db:migrate
bun run db:seed
```

Seed обновляет только учебную заявку `853933` через атомарный `upsert`: связанные плательщик, счёт и 10 позиций обновляются в одной операции. По умолчанию разрешены только локальные PostgreSQL (`localhost`, `127.0.0.1`, `::1`) и сервис `db` из Docker Compose. Удалённые БД блокируются; для явно разрешённой непроизводственной БД требуются `SEED_ALLOW_REMOTE=true` и точное подтверждение `SEED_CONFIRM_TARGET="<host>/<database>"`. Запуск seed внутри Vercel всегда блокируется. Не запускайте seed против Production. В исходных данных 10 позиций: 9 подобраны, одна ожидает подбора. Предварительный итог подобранных позиций — **131 786 ₽**.

### 3. Запустить приложение

Теперь frontend и backend работают в одном Next.js процессе. Из корня проекта достаточно одной команды:

```bash
bun run dev
```

Откройте:

- Кабинет: http://localhost:3000
- Health endpoint: http://localhost:3000/api/health (в demo mode подтверждает доступность приложения; в database mode дополнительно выполняет `SELECT 1` и возвращает HTTP 503 при недоступности PostgreSQL)
- API заявки: http://localhost:3000/api/orders/853933

Для остановки используйте `Ctrl+C` в том же терминале. Второй терминал для API больше не нужен.

### Запуск без PostgreSQL

Чтобы проверить публичный сценарий без Docker и базы, не задавайте `DATABASE_URL` в окружении. Route Handler будет отдавать `src/entities/order/model/demo-order.json`. Это полезно для быстрого просмотра UI и статического демо. При настроенном `DATABASE_URL` сервер будет читать заявку из PostgreSQL через Prisma. Prisma 7 CLI берёт URL для конфигурации из `DATABASE_URL_UNPOOLED`; при `bun run build` Prisma Client генерируется автоматически, но подключение к БД на этапе генерации не выполняется.

## Проверки качества

Установить Chromium один раз:

```bash
bunx playwright install chromium
```

Запуск полного pipeline:

```bash
bun run ci
```

Последовательность:

1. `db:generate` — генерация Prisma Client;
2. `typecheck` — TypeScript для всего приложения;
3. `lint` — ESLint без предупреждений;
4. `test:unit` — денежное форматирование, 10 позиций, 9 подобранных, 1 ожидающая, сумма и доменная консистентность;
5. `test:integration` — HTTP-проверки Next.js Route Handler (200 и 404) в demo mode без реальной БД;
6. `test:e2e` — Playwright / Chromium: отображение заявки, сценарии статусов, независимость оплаты, PDF, мобильная компоновка, навигация и доступное представление прогресса;
7. `build` — production-сборка Next.js.

Отдельные команды:

```bash
bun run typecheck
bun run lint
bun run test:unit
bun run test:integration
bun run test:e2e
bun run build
```

CI запускается GitHub Actions при push и pull request в `main` / `master`. Зависимости устанавливаются через `bun install --frozen-lockfile`; для этого `bun.lock` должен быть создан и закоммичен. Для CI задаются синтаксически корректные `DATABASE_URL` и `DATABASE_URL_UNPOOLED` для конфигурации и генерации Prisma Client, а `USE_DEMO_DATA=true` гарантирует, что integration и E2E проверки не требуют доступной БД.

## Docker

`docker-compose.yml` поднимает только PostgreSQL и публикует его на `127.0.0.1:5734` (можно изменить через `POSTGRES_PORT`). Для локальной работы с Docker сначала поднимите БД и примените миграции из корня проекта:

```bash
docker compose up -d db
bun run db:deploy
bun run db:seed
```

Для сборки и запуска Next.js в Docker (в репозитории должен находиться закоммиченный `bun.lock`):

```bash
docker build -t buyer-cabinet .
docker run --rm --network buyer-cabinet -p 3000:3000 \
  -e DATABASE_URL="postgresql://cabinet:cabinet_dev_password@db:5432/buyer_cabinet?schema=public" \
  buyer-cabinet
```

В production используйте отдельную PostgreSQL с постоянным хранилищем, TLS и отдельным DB-пользователем с минимальными правами. Не публикуйте порт БД в интернет.

## Публикация на Vercel

1. Создать GitHub-репозиторий и отправить исходники в `main`.
2. Импортировать этот репозиторий в Vercel как обычный Next.js проект.
3. Root Directory оставить `.` (корень репозитория).
4. Framework Preset — Next.js; Build Command — `bun run build` (либо значение по умолчанию Vercel).
5. Для Production с Neon задайте `DATABASE_URL` (pooled connection string для runtime) и `DATABASE_URL_UNPOOLED` (direct connection string для Prisma CLI и миграций). Убедитесь, что `USE_DEMO_DATA` не задан или не равен `true`.
6. Применяйте миграции командой `bun run db:deploy` из deployment job или локально, предварительно проверив, что `DATABASE_URL_UNPOOLED` указывает на нужную БД. Не запускайте `bun run db:seed` против Production.
7. Deploy и проверить HTTPS URL без авторизации.

Не используйте `NEXT_PUBLIC_` для `DATABASE_URL` или `USE_DEMO_DATA`: конфигурация базы и переключатель fixture должны оставаться только на сервере.

## Статусы и пользовательский сценарий

Обработка заявки и оплата разделены. Обработка проходит четыре демонстрационных состояния: `RECEIVED` — заявка получена; `MATCHING` — выполняется подбор; `OFFER_READY` — предложение можно оценить и согласовать; `APPROVED` — предложение согласовано. Оплата хранится отдельно (`unpaid` / `paid`) и не меняется автоматически при согласовании предложения.

Демонстрационные переключатели моделируют изменения состояния интерфейса на клиенте и не сохраняют их в базу. Реальное согласование в production должно выполняться отдельным серверным mutation endpoint с проверкой пользовательской сессии, прав доступа и аудитом.

## Ограничения прототипа

- Авторизация, роли и разграничение доступа не реализованы.
- Встроенная fixture и seed содержат одну учебную заявку.
- Нет интеграции с 1С/ERP, поставщиками, банками и платёжными системами.
- Переключение этапов обработки и оплаты — только демонстрация UI, оно не меняет запись в PostgreSQL.
- PDF и реквизиты вымышленные; счёт не предназначен для оплаты.
- Для production необходимо добавить аутентификацию, проверку прав на каждую заявку, аудит изменений, защищённое хранение документов и серверную бизнес-логику согласования.

## AI

AI-инструменты использовались как вспомогательный инструмент при проектировании и подготовке кода. Исходные учебные значения сохранены; критичные расчёты и консистентность заявки проверяются кодом и unit-тестами.
