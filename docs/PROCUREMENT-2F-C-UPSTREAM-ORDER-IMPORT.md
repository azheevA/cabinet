# Этап 2F-C — Upstream Order Ingestion (CSV/XLSX)

## Назначение

Первый ручной канал поступления исходных заказов в persistent Procurement Workspace. Пользователь с правом импорта загружает CSV или XLSX в активную организацию, проверяет preview и отдельно подтверждает создание записей.

Это ограниченный MVP для тестового и начального рабочего импорта. Он не реализует ERP-коннектор, автоматическую синхронизацию, очередь фоновых задач, массовую обработку больших файлов или обновление существующих заказов.

## UX и endpoints

- `/procurement` показывает блок «Импорт исходных заказов» только участникам с capability `import_source_orders`.
- `GET /api/procurement/orders/import/template` скачивает CSV-шаблон с UTF-8 BOM и заголовками.
- Клиент читает CSV локально (UTF-8 или Windows-1251, разделитель comma/semicolon) или XLSX локально (первый worksheet через `read-excel-file`). Содержимое исходного файла не отправляется как binary и не сохраняется сервером.
- `POST /api/procurement/orders/import/preview` принимает 2D array ячеек, повторно валидирует его сервером и показывает новые, уже импортированные и конфликтующие заказы.
- `POST /api/procurement/orders/import` повторно выполняет те же серверные проверки и атомарно создаёт все новые заказы транзакцией.
- После успешного импорта source-order list в React Query инвалидируется и перезагружается.

## Контракт файла

Один data row = одна позиция исходного заказа. Строки с одинаковым `externalOrderId` объединяются в один `Order`.

Обязательные колонки:

- `externalOrderId` — стабильный ID заказа в исходной системе;
- `orderNumber` — видимый номер исходного заказа;
- `payerName`, `payerInn`, `payerAddress` — основные реквизиты плательщика;
- `itemPosition`, `itemName`, `quantity`, `unit` — позиция, наименование, количество и единица.

Опциональные колонки:

- `orderDate` — исходная дата заказа в формате `YYYY-MM-DD`; в XLSX допустима ячейка с датой. Сохраняется отдельно от времени импорта (`createdAt`) и входит в hash идемпотентности;
- `currency` (если пусто — `RUB`; в MVP иное значение не поддерживается);
- `payerKpp`, `payerEmail`, `payerNote`;
- `unitPriceRub` (целое значение или до двух десятичных знаков; допускаются точка/запятая и пробелы-разделители тысяч);
- `supplierName`, `supplierSku`, `shippingEta`.

Плательщик и номер заказа должны повторяться без изменений в каждой строке одного `externalOrderId`. `itemPosition` должен быть уникален внутри заказа. Позиции без цены импортируются с `unitPriceKopecks = null` и `lineTotalKopecks = null`; сумма заказа складывается из известных цен.

Для XLSX нужно использовать первый worksheet; внешние ID/номера с ведущими нулями задавать текстовыми ячейками, чтобы Excel не преобразовал их в число.

## Создаваемые данные

В активную server-side Organization создаются:

- `Order` с опциональной исходной датой `sourceOrderDate` (`DATE`; `createdAt` остаётся временем импорта), `processingStatus=RECEIVED`, `paymentStatus=UNPAID`, `currency=RUB`, `processedCount=0` и `totalCount` по числу строк;
- `Payer` со значениями из повторяющихся order-level колонок;
- `OrderItem` с исходным `position`, `clientName`, `quantity`, `unit`, optional price/supplier/ETA и статусом `PENDING`.

`Invoice`, suppliers, offers, allocations, procurement cycles и purchase orders не создаются. Новый заказ появляется в списке source Orders; закупочный цикл создаётся отдельно обычным workflow 2F-A.

## Идентичность и повторный импорт

`Order` получает nullable поля `externalSource`, `externalId`, `externalPayloadHash`, `externalIdentityKey` и `sourceOrderDate`. `externalIdentityKey` — каноническая строка `organizationId:externalSource:externalId`; nullable single-field unique index и DB CHECK обеспечивают tenant-scoped уникальность и соответствие ключа исходным полям без backfill старых заказов. Для импортированных файлов `externalSource=CSV_XLSX`; SHA-256 hash рассчитывается из нормализованных order header, payer и отсортированных item snapshots.

- Тот же external ID, номер и hash: duplicate replay, пропустить без записи.
- Тот же external ID, но другой номер или hash: conflict; не обновлять существующую запись.
- Номер заказа уже занят другой записью: conflict; не раскрывать tenant-владельца.
- Если файл содержит conflict, вся транзакция импорта отклоняется без частичного создания.
- Импорты в рамках tenant сериализуются transaction advisory lock; DB unique keys остаются окончательной защитой от конкурентной записи.

Заказы, уже включённые в procurement history, никогда не обновляются импортом. Исправление исходного заказа или sync/revision semantics — отдельный будущий этап.

## Безопасность

- `organizationId` никогда не берётся из файла или body; используется только active membership из проверенной server session.
- Capability `import_source_orders`: OWNER, ADMIN, PROCUREMENT_MANAGER. BUYER и VIEWER не могут импортировать.
- Write path повторно проверяет session, user, membership и capability внутри transaction через `lockProcurementActor` и запрещает demo organization.
- POST endpoints требуют same-origin, строгий body schema и предел parsed JSON body 8 MiB.
- В MVP: binary file max 5 MiB, до 500 data rows, до 5 MB XLSX file, один first worksheet; сервер повторно проверяет все ячейки, размеры, обязательные поля, валюту, количества, суммы, дубли позиций и согласованность order header.
- Import audit event `SOURCE_ORDERS_IMPORTED` привязывает actor и organization к verified session context; payload не записывает реквизиты плательщика.

## Migration

`20261228160000_add_source_order_import_identity` добавляет nullable поля `externalSource`, `externalId`, `externalPayloadHash`, `externalIdentityKey`, `sourceOrderDate`, pair/hash CHECK и unique index по nullable `externalIdentityKey`. Existing demo/legacy Orders не backfill-ятся и остаются с NULL во всех новых колонках. Эта migration предназначена только для локальной БД на этапе проверки; Preview/Production/Neon не менять.

## Примерные файлы

- `docs/examples/upstream-order-import-sample.csv` — синтетический CSV с двумя позициями одного заказа.
- `tests/fixtures/upstream-order-import-sample.xlsx` — тот же набор данных в XLSX; тест проверяет, что импорт двух форматов даёт одинаковый payload hash.

Оба файла содержат только явно тестовые реквизиты (`BC-TEST-*`, домен `example.test`). Подтверждение импорта создаёт постоянный тестовый Order в активной локальной организации; для чистого UI-preview можно выбрать файл и не нажимать «Импортировать». Не используйте sample на Production.

## Проверки

- Unit: CSV parser (BOM, semicolon/comma, quoted separators, multiline values, escaped quotes); validation/grouping; currency and amount boundaries; duplicate positions; same external ID consistency; stable payload hash; exact replay vs changed-payload conflict; tenant order-number collision; migration contract.
- Integration: preview is read-only; commit creates Order/Payer/OrderItems; repeated import is idempotent; changed payload does not overwrite; client-supplied tenant context rejected; concurrent identical commits produce one create and one replay.
- Manual: download template; fill two or more item rows with same externalOrderId; preview; commit; verify order in source orders; start a procurement cycle; repeat same file; modify one field and verify conflict.

## Ограничения первой версии

- Только RUB, один worksheet XLSX, до 500 item rows, до 5 MiB source file.
- Не синхронизирует последующие изменения и отмены из upstream.
- Не создаёт suppliers на основании supplierName; это snapshot hint только в OrderItem.
- Не создаёт закупочный цикл автоматически.
- Нельзя импортировать public demo order №853933 или данные из training fixtures в коммерческую organization.
