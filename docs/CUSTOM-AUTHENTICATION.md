# Buyer Cabinet — собственная аутентификация и авторизация (2E-C)

**Статус пакета:** подготовлен для локального применения и проверки; до успешного `bun run ci` у пользователя не считать принятым или готовым к удалённому окружению.

## Цель и границы

Этап 2E-C добавляет собственный first-party password authentication и tenant-aware authorization без Better Auth, Auth.js или другой auth framework. Используются Node.js crypto, Next.js Route Handlers / cookies и PostgreSQL через существующий Prisma 7 client.

Регистрация открыта только по одноразовому приглашению организации. Первый OWNER создаётся отдельной интерактивной локальной CLI-командой. Клиент не может выбрать себе роль или передать доверенный `organizationId`: организация берётся только из действующей серверной сессии и активного `OrganizationMembership`.

Пакет не открывает новые procurement write APIs. Он создаёт security boundary, UI учётной записи, invite/session lifecycle и защищает существующее чтение заказов. Подключение коммерческих write APIs — следующий этап 2E-D.

## Данные и миграция

Миграция `20261224120000_add_custom_authentication` добавляет:

- `User` — уникальный нормализованный email, имя, status и scrypt password hash;
- `OrganizationMembership` — уникальное членство user + organization, статус и роль;
- `AuthSession` — hash сессионного токена, expiry, revocation, last-seen и активная организация;
- `OrganizationInvitation` — одноразовое приглашение с hash токена, ролью, сроком и lifecycle;
- `PasswordResetToken` — одноразовый токен сброса с hash, expiry и consumed state;
- `AuthLoginThrottle` — общий для serverless instances DB-backed счётчик попыток;
- `SecurityAuditEvent` — tenant-scoped security audit history.

Миграция аддитивная: она не переписывает и не удаляет `Order`, `OrderItem`, `Payer`, `Invoice`, Supplier и существующую procurement history. Security audit защищён от UPDATE, DELETE и TRUNCATE триггерами. Внешние ключи аудита используют RESTRICT, чтобы не удалять связанные identity records вместе с журналом.

## Пароли, токены и сессии

- Пароль хранится только как salted scrypt hash: `N=32768`, `r=8`, `p=3`, 64-byte derived key, 16-byte random salt. Минимум — 15 символов; максимум — 128 символов и 1024 UTF-8 bytes. Нет искусственных правил обязательных цифр/символов.
- Сессионный токен содержит 256 bits случайности. В PostgreSQL хранится только SHA-256 verifier, никогда не сырой bearer token.
- Cookie: HttpOnly, SameSite=Lax, Secure в production, Path=/; production cookie использует `__Host-` prefix. Срок сессии фиксированный — 7 дней. Сервер проверяет expiry, revocation, User status и текущее membership при каждом запросе.
- Все сессии пользователя можно отозвать; смена/сброс пароля отзывает существующие сессии. Последняя смена активности обновляется не чаще одного раза в пять минут.
- Login throttle общий для всех serverless instances: HMAC-keyed email + IP, 10 неудачных попыток за 15 минут, блокировка на 15 минут. Успешный login очищает email counter, но не общий IP counter.
- Cookie-authenticated mutations проверяют точный Origin и JSON content type. JSON body ограничен 16 KiB при потоковом чтении.
- `AUTH_SECRET` должен быть случайным секретом не короче 32 bytes и используется для HMAC rate-limit keys. Один и тот же секрет не следует повторно использовать между окружениями.

## Роли и capabilities

| Роль | Возможности |
|---|---|
| `OWNER` | Все текущие capabilities, включая управление организацией, участниками и журналом |
| `ADMIN` | Управление участниками и коммерческими операциями, но не `manage_organization`; не может назначить OWNER или ADMIN |
| `PROCUREMENT_MANAGER` | Чтение заказов/закупок, поставщики, предложения, распределения, PO, receipts и audit |
| `BUYER` | Чтение заказов/закупок и распределение объёмов |
| `VIEWER` | Только чтение заказов и закупок |

Права вычисляются серверной policy-функцией из активной membership. Скрытие кнопок в UI не является проверкой права. Чувствительные операции повторно проверяют membership/role внутри транзакции под блокировкой строки организации. Последний активный OWNER не может быть понижен или приостановлен.

## Потоки

1. **Initial Owner:** `bun run auth:bootstrap` интерактивно создаёт первую Organization, User и OWNER membership. Команда требует обе DB URL, проверяет совпадение DB endpoint/database, требует точного `AUTH_BOOTSTRAP_CONFIRM_TARGET`, запрещена при `NODE_ENV=production`, по умолчанию разрешает только localhost и сериализует bootstrap через PostgreSQL advisory lock. Пароль вводится в скрытом режиме.
2. **Login:** email нормализуется; ответы для неизвестного, disabled и неверного password account не раскрывают существование пользователя; используется dummy scrypt verification; ошибки учитываются общим rate limiter.
3. **Invitation:** OWNER/ADMIN с `manage_members` создаёт приглашение. Raw token показывается один раз в виде URL fragment (`#token=...`) для ручной безопасной передачи: fragment не отправляется серверу при GET страницы и удаляется из адресной строки после захвата клиентским компонентом. Путь отдаёт API, а текущий origin добавляется в браузере — bearer URL не строится из потенциально недоверенного Host header. В БД остаётся только hash. Срок — 48 часов, токен одноразовый. Новый пользователь задаёт имя и пароль; существующий пользователь должен войти под тем же email.
4. **Organization switch:** сервер убеждается в активном membership, а затем атомарно меняет active organization в текущей сессии.
5. **Account:** доступны просмотр membership, смена пароля, список и отзыв сессий, выход, завершение всех сессий; OWNER/ADMIN с нужной capability управляют приглашениями и участниками; доступен tenant-scoped audit log.
6. **Password reset:** в этой версии email delivery не настроена. OWNER/ADMIN могут выпустить одноразовую ссылку для пользователя с membership только в одной организации и передать её вручную по уже подтверждённому защищённому каналу. Самостоятельный email recovery flow пока не реализован.

## Tenant boundary и публичное демо

- `/api/orders/[number]` без сессии возвращает только известную учебную заявку `853933`, выбирая запись с `Organization.isDemo=true`.
- Пользователь сессии получает доступ к заказам только в active organization и с `view_orders`. Исключение — read-only fallback известной публичной demo-заявки `853933`.
- Иные order numbers без активной membership/capability дают 404/403. Client-supplied `organizationId` не является источником доверия.
- Server-only PO generation helper больше не принимает `organizationId`; он получает его из `requireCapability("manage_purchase_orders")`.
- UI Procurement Workspace пока остаётся demo/React-state интерфейсом; persistent procurement write API отсутствуют.

## Локальная настройка и проверка

В локальном `.env` должны быть `DATABASE_URL` и `DATABASE_URL_UNPOOLED`, указывающие на одну и ту же локальную БД `localhost:5734/buyer_cabinet`, и уникальный локальный `AUTH_SECRET`. Сгенерировать секрет можно локально:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Секрет вставляется непосредственно в локальный `.env`; его не выводить в чат и не коммитить. Не использовать placeholder из `.env.example`.

Порядок после применения patch:

1. Убедиться, что **обе** DB URL указывают на `localhost:5734/buyer_cabinet`.
2. Настроить локальный `AUTH_SECRET`.
3. `bun run db:generate`.
4. `bun run db:deploy` — только после повторной проверки локальной `DATABASE_URL_UNPOOLED`; эта команда не должна подключаться к Neon.
5. Выполнить целевые auth tests и полный `bun run ci`.
6. Только после успешных тестов и review создать первого локального OWNER командой `bun run auth:bootstrap`. Ввести подтверждение цели `localhost:5734/buyer_cabinet`.

Состав ожидаемого полного CI после добавления текущих тестов: 115 unit + 31 integration + 15 E2E = **161 tests**. Это ожидаемый подсчёт, а не подтверждённый результат. В среде подготовки пакета нет Bun/Prisma CLI/PostgreSQL runtime, поэтому `db:generate`, `db:deploy`, integration suite и полный CI здесь не выполнялись.

## Ограничения до следующих этапов

- Нет OAuth/SSO, MFA, подтверждения email, SMTP/email sender и self-service password recovery. Приглашения и reset links передаются вручную. Не открывать регистрацию для произвольных адресов.
- Пароли хешируются scrypt; нет миграции старых password hashes, поскольку прежней пользовательской модели ещё не было.
- Нет UI/маршрутов для изменения глобального `User.status` и удаления учётной записи; membership можно приостановить.
- Security audit защищён SQL triggers от обычного UPDATE/DELETE/TRUNCATE, но владелец/администратор самой PostgreSQL может изменить схему или отключить trigger. Это не внешнее WORM-хранилище.
- До 2E-D любые новые procurement read/write endpoints обязаны использовать `requireAuthenticatedUser` / `requireCapability`, активное tenant scope и проверку capability внутри транзакций для изменений. Нельзя экспортировать DB helpers в публичные routes без authz.
- Не применять эту миграцию к Neon Preview или Production до отдельной migration review, изолированной Preview branch и явного согласования. Отложенная Preview DB alignment задача сохраняется в `BUYER-CABINET-HANDOFF.md`.
