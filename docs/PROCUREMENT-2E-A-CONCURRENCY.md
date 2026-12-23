# Procurement Persistence — 2E-A concurrency tests

**Статус:** применено и подтверждено пользователем локальным PostgreSQL integration test и полным CI.
**Подтверждённый feature commit:** `7ae0fd1` (`Add PostgreSQL concurrency coverage for procurement`).
**Подтверждённый полный CI:** 87 unit + 18 integration + 15 E2E = **120 passed**; Prisma generate, TypeScript, ESLint и Next.js production build — PASS.
**Область:** реальные многосессионные гонки в PostgreSQL между allocation, offer revisions, withdrawals и генерацией заказов поставщикам.

## Что реализовано

Все конкурентные сценарии выполняются через независимые `PoolClient`. Тесты синхронизируют порядок действий реальной блокировкой строк и проверяют `pg_stat_activity`: backend, который должен ждать, обязан фактически находиться в `wait_event_type = 'Lock'`. Два Promise на одном соединении не считаются доказательством конкурентного выполнения.

В `tests/integration/supplier-purchase-order-generation.test.ts` находятся четыре базовых и восемь дополнительных concurrency / fault-injection сценариев:

1. **Две генерации одного цикла.** Второй backend ждёт `ProcurementRequest FOR UPDATE`; после первого commit повторная генерация возвращает тот же набор PO ID, без дубликатов заголовков и строк.
2. **Конкурирующие allocations.** Два независимых соединения пытаются распределить по 6 единиц при потребности 10. Только одно распределение фиксируется; второе отклоняется с SQLSTATE `23514`.
3. **Generation получает lock первой.** Allocation ждёт. Генерация видит неполное распределение и отклоняется; после освобождения lock allocation проходит, частичных PO не остаётся.
4. **Allocation получает lock первым.** Генерация ждёт commit allocation, затем видит полное распределение и создаёт согласованный набор PO.
5. **Новая OfferRevision против allocation.** Revision №2 ждёт lock; allocation сохраняет ссылку на точную Revision №1.
6. **Allocation первой против withdrawal.** Withdrawal ждёт commit allocation и после ожидания отклоняется; Supplier остаётся ACTIVE.
7. **Withdrawal первым против allocation.** Allocation ждёт commit withdrawal и затем отклоняется; Supplier остаётся WITHDRAWN, allocation не появляется.
8. **Fault injection.** Тестовый BEFORE INSERT trigger выбрасывает ошибку при записи строки PO после создания заголовка; transaction rollback удаляет и заголовки, и строки, а ProcurementRequest остаётся DRAFT.

## Изоляция и очистка тестовых данных

Обычные integration tests используют транзакцию с `ROLLBACK`. Для гонок нужны committed fixtures, иначе независимые соединения не смогут видеть записи друг друга. Каждая committed fixture получает новый UUID организации и очищается отдельной транзакцией в порядке зависимостей. Cleanup отключает только конкретные пользовательские защитные триггеры в той же транзакции и восстанавливает их состояние до commit; FK constraints остаются активными.

Подключение разрешено только к `localhost` или `127.0.0.1`, порту `5734`, базе `buyer_cabinet`. Neon и Production не используются. GitHub Actions поднимает PostgreSQL service и применяет миграции перед CI.

## Подтверждение

Последний пользовательский полный CI после 2E-A: **120/120**. Это результат пользовательского запуска в локальном окружении; в текущей среде подготовки архива эти тесты повторно не запускались.

Следующий этап 2E-B добавляет receipts / discrepancies / PO events и отдельные lifecycle tests. Его миграция и интеграционные тесты должны быть проверены локально до любого deployment. Аутентификация и membership остаются отдельным блокером перед публичным write API.
