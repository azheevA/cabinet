import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";

const databaseUrl = process.env.DATABASE_URL;
let isLocalProcurementDatabase = false;

if (databaseUrl) {
  try {
    const parsedUrl = new URL(databaseUrl);
    isLocalProcurementDatabase =
      (parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1") &&
      parsedUrl.port === "5734" &&
      parsedUrl.pathname === "/buyer_cabinet";
  } catch {
    isLocalProcurementDatabase = false;
  }
}

// Transactional tests roll back their fixtures. Multi-session race tests commit
// isolated fixtures briefly, then remove them in a dedicated cleanup transaction.
// This file refuses Neon, Production, and every database except the local test DB.
const pool = isLocalProcurementDatabase && databaseUrl
  ? new Pool({ connectionString: databaseUrl, max: 4 })
  : null;

interface FixtureOptions {
  allocationQuantities: number[];
  offerCount?: number;
  compatibility?: "CONFIRMED" | "REVIEW_REQUIRED";
}

interface ProcurementFixture {
  organizationId: string;
  orderId: string;
  requestId: string;
  requestItemId: string;
  supplierIds: string[];
  offerIds: string[];
  revisionIds: string[];
  sourceItemId: string;
}

async function withRollback<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");

  const client = await pool.connect();
  await client.query("BEGIN");
  try {
    return await callback(client);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

async function createFixture(
  client: PoolClient,
  options: FixtureOptions,
): Promise<ProcurementFixture> {
  const organizationId = randomUUID();
  const orderId = randomUUID();
  const sourceItemId = randomUUID();
  const requestId = randomUUID();
  const requestItemId = randomUUID();
  const supplierIds: string[] = [];
  const offerIds: string[] = [];
  const revisionIds: string[] = [];

  await client.query(
    `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
     VALUES ($1, $2, false, CURRENT_TIMESTAMP)`,
    [organizationId, `Integration organization ${organizationId.slice(0, 8)}`],
  );

  await client.query(
    `INSERT INTO "Order" (
       "id", "number", "paymentStatus", "processingStatus", "currency",
       "processedCount", "totalCount", "totalKopecks", "processingNote",
       "organizationId", "updatedAt"
     ) VALUES ($1, $2, 'UNPAID', 'RECEIVED', 'RUB', 0, 1, 0, 'integration test', $3, CURRENT_TIMESTAMP)`,
    [orderId, `IT-${randomUUID()}`, organizationId],
  );

  await client.query(
    `INSERT INTO "OrderItem" (
       "id", "orderId", "position", "clientName", "quantity", "unit", "status"
     ) VALUES ($1, $2, 1, 'Integration source product', 10, 'шт', 'MATCHED')`,
    [sourceItemId, orderId],
  );

  await client.query(
    `INSERT INTO "ProcurementRequest" (
       "id", "organizationId", "orderId", "cycleNumber", "status", "updatedAt"
     ) VALUES ($1, $2, $3, 1, 'DRAFT', CURRENT_TIMESTAMP)`,
    [requestId, organizationId, orderId],
  );

  await client.query(
    `INSERT INTO "ProcurementRequestItem" (
       "id", "organizationId", "procurementRequestId", "requestOrderId", "sourceOrderId",
       "sourceOrderItemId", "position", "clientName", "requestedQuantity", "unit"
     ) VALUES ($1, $2, $3, $4, $4, $5, 1, 'Integration source product', 10, 'шт')`,
    [requestItemId, organizationId, requestId, orderId, sourceItemId],
  );

  const offerCount = options.offerCount ?? options.allocationQuantities.length;
  for (let index = 0; index < offerCount; index += 1) {
    const quantity = options.allocationQuantities[index];
    const supplierId = randomUUID();
    const offerId = randomUUID();
    const revisionId = randomUUID();
    const allocationId = randomUUID();
    supplierIds.push(supplierId);
    offerIds.push(offerId);
    revisionIds.push(revisionId);

    const supplierName = `Integration supplier ${index + 1}`;
    await client.query(
      `INSERT INTO "Supplier" (
         "id", "organizationId", "name", "inn", "kpp", "address", "email", "phone", "updatedAt"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)`,
      [supplierId, organizationId, supplierName, `77000000${index}0`, "770001001", `Test address ${index + 1}`, `supplier${index + 1}@example.test`, "+70000000000"],
    );

    await client.query(
      `INSERT INTO "SupplierOffer" (
         "id", "organizationId", "procurementRequestItemId", "requestItemOrganizationId",
         "supplierId", "supplierOrganizationId", "status", "updatedAt"
       ) VALUES ($1, $2, $3, $2, $4, $2, 'ACTIVE', CURRENT_TIMESTAMP)`,
      [offerId, organizationId, requestItemId, supplierId],
    );

    const unitPriceKopecks = index === 0 ? 1_000 : 900;
    await client.query(
      `INSERT INTO "OfferRevision" (
         "id", "organizationId", "supplierOfferId", "supplierOfferOrganizationId",
         "revisionNumber", "productName", "supplierSku", "unitPriceKopecks",
         "availableQuantity", "minOrderQuantity", "shippingEta", "validityDays",
         "compatibility", "recommendation"
       ) VALUES ($1, $2, $3, $2, 1, $4, $5, $6, 100, 1, '2 рабочих дня', NULL, $7, NULL)`,
      [revisionId, organizationId, offerId, `Supplier product ${index + 1}`, `SKU-${index + 1}`, unitPriceKopecks, options.compatibility ?? "CONFIRMED"],
    );

    if (quantity !== undefined) {
      await client.query(
        `INSERT INTO "ProcurementAllocation" (
           "id", "organizationId", "procurementRequestItemId", "supplierOfferId",
           "supplierOfferItemId", "supplierOfferOrganizationId", "offerRevisionId",
           "revisionSupplierOfferId", "revisionOrganizationId", "quantity", "updatedAt"
         ) VALUES ($1, $2, $3, $4, $3, $2, $5, $4, $2, $6, CURRENT_TIMESTAMP)`,
        [allocationId, organizationId, requestItemId, offerId, revisionId, quantity],
      );
    }
  }

  return {
    organizationId,
    orderId,
    requestId,
    requestItemId,
    supplierIds,
    offerIds,
    revisionIds,
    sourceItemId,
  };
}

async function insertOfferRevision(
  client: PoolClient,
  fixture: ProcurementFixture,
  offerIndex: number,
  revisionNumber: number,
  unitPriceKopecks: number,
): Promise<void> {
  await client.query(
    `INSERT INTO "OfferRevision" (
       "id", "organizationId", "supplierOfferId", "supplierOfferOrganizationId",
       "revisionNumber", "productName", "supplierSku", "unitPriceKopecks",
       "availableQuantity", "minOrderQuantity", "shippingEta", "validityDays",
       "compatibility", "recommendation"
     ) VALUES (gen_random_uuid()::TEXT, $1, $2, $1, $3, $4, $5, $6, 100, 1, '3 рабочих дня', NULL, 'CONFIRMED', NULL)`,
    [
      fixture.organizationId,
      fixture.offerIds[offerIndex],
      revisionNumber,
      `Revised supplier product ${revisionNumber}`,
      `REV-${revisionNumber}`,
      unitPriceKopecks,
    ],
  );
}

async function insertAllocation(
  client: PoolClient,
  fixture: ProcurementFixture,
  offerIndex: number,
  quantity: number,
): Promise<void> {
  await client.query(
    `INSERT INTO "ProcurementAllocation" (
       "id", "organizationId", "procurementRequestItemId", "supplierOfferId",
       "supplierOfferItemId", "supplierOfferOrganizationId", "offerRevisionId",
       "revisionSupplierOfferId", "revisionOrganizationId", "quantity", "updatedAt"
     ) VALUES (gen_random_uuid()::TEXT, $1, $2, $3, $2, $1, $4, $3, $1, $5, CURRENT_TIMESTAMP)`,
    [fixture.organizationId, fixture.requestItemId, fixture.offerIds[offerIndex], fixture.revisionIds[offerIndex], quantity],
  );
}

async function withCommittedFixture<T>(
  options: FixtureOptions,
  callback: (fixture: ProcurementFixture) => Promise<T>,
): Promise<T> {
  if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");

  const setupClient = await pool.connect();
  let fixture: ProcurementFixture;
  await setupClient.query("BEGIN");
  try {
    fixture = await createFixture(setupClient, options);
    await setupClient.query("COMMIT");
  } catch (error) {
    await setupClient.query("ROLLBACK");
    throw error;
  } finally {
    setupClient.release();
  }

  try {
    return await callback(fixture);
  } finally {
    await cleanupCommittedFixture(fixture);
  }
}

async function cleanupCommittedFixture(fixture: ProcurementFixture): Promise<void> {
  if (!pool) return;

  const client = await pool.connect();
  await client.query("BEGIN");
  try {
    // These guards intentionally protect historical rows during normal use.
    // They are disabled only inside this transaction to remove this isolated local test tenant.
    // Creating a PO now writes an append-only event, so its immutable guard must also be
    // disabled temporarily before the fixture's event rows can be removed ahead of the PO.
    await client.query('ALTER TABLE "SupplierPurchaseOrderItem" DISABLE TRIGGER "SupplierPurchaseOrderItem_immutable"');
    await client.query('ALTER TABLE "SupplierPurchaseOrder" DISABLE TRIGGER "SupplierPurchaseOrder_delete_guard"');
    await client.query('ALTER TABLE "SupplierPurchaseOrderEvent" DISABLE TRIGGER "SupplierPurchaseOrderEvent_immutable"');
    await client.query('ALTER TABLE "OfferRevision" DISABLE TRIGGER "OfferRevision_immutable"');

    await client.query('DELETE FROM "SupplierPurchaseOrderEvent" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "SupplierPurchaseOrderItem" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "SupplierPurchaseOrder" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "ProcurementAllocation" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "OfferRevision" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "SupplierOffer" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "ProcurementRequestItem" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "ProcurementRequest" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "Supplier" WHERE "organizationId" = $1', [fixture.organizationId]);
    await client.query('DELETE FROM "OrderItem" WHERE "orderId" = $1', [fixture.orderId]);
    await client.query('DELETE FROM "Order" WHERE "id" = $1 AND "organizationId" = $2', [fixture.orderId, fixture.organizationId]);
    await client.query('DELETE FROM "Organization" WHERE "id" = $1', [fixture.organizationId]);

    await client.query('ALTER TABLE "OfferRevision" ENABLE TRIGGER "OfferRevision_immutable"');
    await client.query('ALTER TABLE "SupplierPurchaseOrderEvent" ENABLE TRIGGER "SupplierPurchaseOrderEvent_immutable"');
    await client.query('ALTER TABLE "SupplierPurchaseOrder" ENABLE TRIGGER "SupplierPurchaseOrder_delete_guard"');
    await client.query('ALTER TABLE "SupplierPurchaseOrderItem" ENABLE TRIGGER "SupplierPurchaseOrderItem_immutable"');
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getBackendPid(client: PoolClient): Promise<number> {
  const result = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
  const pid = result.rows[0]?.pid;
  if (typeof pid !== "number" || !Number.isInteger(pid)) {
    throw new Error("Could not determine PostgreSQL backend PID for concurrency test");
  }
  return pid;
}

async function waitForLockWait(observer: PoolClient, blockedPid: number): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await observer.query(
      `SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1`,
      [blockedPid],
    );
    if (result.rows[0]?.wait_event_type === "Lock") return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(`PostgreSQL backend ${blockedPid} did not enter a lock wait within 5 seconds`);
}

type QueryOutcome<T> = { ok: true; value: T } | { ok: false; error: unknown };

function captureQuery<T>(promise: Promise<T>): Promise<QueryOutcome<T>> {
  return promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
}

const databaseDescribe = describe.skipIf(!pool);

databaseDescribe("PostgreSQL supplier purchase order generation", () => {
  afterAll(async () => {
    await pool?.end();
  });

  it("generates one immutable order per supplier and returns the same orders on repeat calls", async () => {
    await withRollback(async (client) => {
      const fixture = await createFixture(client, { allocationQuantities: [4, 6] });

      const firstCall = await client.query(
        `SELECT * FROM "generate_supplier_purchase_orders"($1, $2) ORDER BY "supplierId"`,
        [fixture.organizationId, fixture.requestId],
      );
      expect(firstCall.rows).toHaveLength(2);
      expect(firstCall.rows.map((row) => row.totalKopecks).sort()).toEqual(["4000", "5400"]);
      expect(firstCall.rows.every((row) => /^PO-\d{8}-\d{8,}$/.test(row.orderNumber))).toBe(true);

      const secondCall = await client.query(
        `SELECT * FROM "generate_supplier_purchase_orders"($1, $2) ORDER BY "supplierId"`,
        [fixture.organizationId, fixture.requestId],
      );
      expect(secondCall.rows.map((row) => row.purchaseOrderId)).toEqual(
        firstCall.rows.map((row) => row.purchaseOrderId),
      );

      const counts = await client.query(
        `SELECT
           (SELECT COUNT(*) FROM "SupplierPurchaseOrder" WHERE "organizationId" = $1 AND "procurementRequestId" = $2) AS orders,
           (SELECT COUNT(*) FROM "SupplierPurchaseOrderItem" WHERE "organizationId" = $1 AND "procurementRequestId" = $2) AS items,
           (SELECT "status"::TEXT FROM "ProcurementRequest" WHERE "id" = $2 AND "organizationId" = $1) AS request_status`,
        [fixture.organizationId, fixture.requestId],
      );
      expect(counts.rows[0]).toMatchObject({ orders: "2", items: "2", request_status: "COMPLETED" });

      await client.query("SET CONSTRAINTS ALL IMMEDIATE");

      const lineSnapshots = await client.query(
        `SELECT "quantity", "unitPriceKopecks", "lineTotalKopecks", "sourceOrderItemId"
           FROM "SupplierPurchaseOrderItem"
          WHERE "organizationId" = $1 AND "procurementRequestId" = $2
          ORDER BY "quantity"`,
        [fixture.organizationId, fixture.requestId],
      );
      expect(lineSnapshots.rows.map((row) => [row.quantity, row.unitPriceKopecks, row.lineTotalKopecks])).toEqual([
        [4, 1000, "4000"],
        [6, 900, "5400"],
      ]);
      expect(lineSnapshots.rows.every((row) => row.sourceOrderItemId === fixture.sourceItemId)).toBe(true);

      await client.query(
        `UPDATE "Supplier" SET "name" = 'Renamed supplier after issue' WHERE "id" = $1`,
        [fixture.supplierIds[0]],
      );
      const snapshot = await client.query(
        `SELECT "supplierName" FROM "SupplierPurchaseOrder"
         WHERE "organizationId" = $1 AND "procurementRequestId" = $2 AND "supplierId" = $3`,
        [fixture.organizationId, fixture.requestId, fixture.supplierIds[0]],
      );
      expect(snapshot.rows[0].supplierName).toBe("Integration supplier 1");
    });
  });

  it("rejects generation until every requested unit is allocated", async () => {
    await withRollback(async (client) => {
      const fixture = await createFixture(client, { allocationQuantities: [4] });
      await client.query("SAVEPOINT incomplete_generation");
      await expect(
        client.query(
          `SELECT * FROM "generate_supplier_purchase_orders"($1, $2)`,
          [fixture.organizationId, fixture.requestId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT incomplete_generation");

      const state = await client.query(
        `SELECT request."status"::TEXT AS status,
                (SELECT COUNT(*) FROM "SupplierPurchaseOrder" purchase_order
                 WHERE purchase_order."procurementRequestId" = request."id") AS order_count
           FROM "ProcurementRequest" request WHERE request."id" = $1`,
        [fixture.requestId],
      );
      expect(state.rows[0]).toMatchObject({ status: "DRAFT", order_count: "0" });
    });
  });

  it("rejects offers marked for compatibility review", async () => {
    await withRollback(async (client) => {
      const fixture = await createFixture(client, {
        allocationQuantities: [10],
        compatibility: "REVIEW_REQUIRED",
      });

      await client.query("SAVEPOINT review_required_generation");
      await expect(
        client.query(
          `SELECT * FROM "generate_supplier_purchase_orders"($1, $2)`,
          [fixture.organizationId, fixture.requestId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT review_required_generation");

      const orders = await client.query(
        `SELECT COUNT(*) FROM "SupplierPurchaseOrder" WHERE "procurementRequestId" = $1`,
        [fixture.requestId],
      );
      expect(orders.rows[0].count).toBe("0");
    });
  });

  it("prevents editing commercial snapshots and invalid purchase order status jumps", async () => {
    await withRollback(async (client) => {
      const fixture = await createFixture(client, { allocationQuantities: [10] });
      const generated = await client.query(
        `SELECT * FROM "generate_supplier_purchase_orders"($1, $2)`,
        [fixture.organizationId, fixture.requestId],
      );
      expect(generated.rows).toHaveLength(1);
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");

      const purchaseOrderId = generated.rows[0].purchaseOrderId as string;
      const savepoint = async (name: string, operation: () => Promise<unknown>) => {
        await client.query(`SAVEPOINT ${name}`);
        try {
          await operation();
          throw new Error(`Expected ${name} operation to fail`);
        } catch (error) {
          expect(error).toMatchObject({ code: "23514" });
          await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
        }
      };

      await savepoint("immutable_item", () => client.query(
        `UPDATE "SupplierPurchaseOrderItem" SET "productName" = 'tampered'
         WHERE "supplierPurchaseOrderId" = $1`,
        [purchaseOrderId],
      ));
      await savepoint("immutable_header", () => client.query(
        `UPDATE "SupplierPurchaseOrder" SET "supplierName" = 'tampered' WHERE "id" = $1`,
        [purchaseOrderId],
      ));
      await savepoint("invalid_status", () => client.query(
        `UPDATE "SupplierPurchaseOrder" SET "status" = 'FULFILLED' WHERE "id" = $1`,
        [purchaseOrderId],
      ));

      await client.query(
        `UPDATE "SupplierPurchaseOrder" SET "status" = 'ISSUED' WHERE "id" = $1`,
        [purchaseOrderId],
      );
      await client.query(
        `UPDATE "SupplierPurchaseOrder" SET "status" = 'ACKNOWLEDGED' WHERE "id" = $1`,
        [purchaseOrderId],
      );
      await savepoint("fulfillment_requires_receipt", () => client.query(
        `UPDATE "SupplierPurchaseOrder" SET "status" = 'FULFILLED' WHERE "id" = $1`,
        [purchaseOrderId],
      ));
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    });
  });

  it("serializes simultaneous generation calls from independent PostgreSQL sessions", async () => {
    await withCommittedFixture({ allocationQuantities: [4, 6] }, async (fixture) => {
      if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");
      const first = await pool.connect();
      const second = await pool.connect();
      const observer = await pool.connect();
      let firstInTransaction = false;
      let secondInTransaction = false;

      try {
        await first.query("BEGIN");
        firstInTransaction = true;
        await first.query(
          'SELECT "id" FROM "ProcurementRequest" WHERE "id" = $1 FOR UPDATE',
          [fixture.requestId],
        );

        await second.query("BEGIN");
        secondInTransaction = true;
        await second.query("SET LOCAL statement_timeout = '8s'");
        const secondPid = await getBackendPid(second);
        const secondCall = captureQuery(second.query(
          'SELECT * FROM "generate_supplier_purchase_orders"($1, $2)',
          [fixture.organizationId, fixture.requestId],
        ));
        await waitForLockWait(observer, secondPid);

        const firstResult = await first.query(
          'SELECT * FROM "generate_supplier_purchase_orders"($1, $2)',
          [fixture.organizationId, fixture.requestId],
        );
        await first.query("COMMIT");
        firstInTransaction = false;

        const secondOutcome = await secondCall;
        expect(secondOutcome.ok).toBe(true);
        if (!secondOutcome.ok) throw secondOutcome.error;
        await second.query("COMMIT");
        secondInTransaction = false;

        const firstIds = firstResult.rows.map((row) => row.purchaseOrderId).sort();
        const secondIds = secondOutcome.value.rows.map((row) => row.purchaseOrderId).sort();
        expect(firstIds).toHaveLength(2);
        expect(secondIds).toEqual(firstIds);

        const counts = await observer.query(
          `SELECT
             (SELECT COUNT(*) FROM "SupplierPurchaseOrder" WHERE "organizationId" = $1 AND "procurementRequestId" = $2) AS orders,
             (SELECT COUNT(*) FROM "SupplierPurchaseOrderItem" WHERE "organizationId" = $1 AND "procurementRequestId" = $2) AS items`,
          [fixture.organizationId, fixture.requestId],
        );
        expect(counts.rows[0]).toEqual({ orders: "2", items: "2" });
      } finally {
        if (firstInTransaction) await first.query("ROLLBACK").catch(() => undefined);
        if (secondInTransaction) await second.query("ROLLBACK").catch(() => undefined);
        first.release();
        second.release();
        observer.release();
      }
    });
  });

  it("prevents two independent sessions from over-allocating one request item", async () => {
    await withCommittedFixture({ allocationQuantities: [], offerCount: 2 }, async (fixture) => {
      if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");
      const winner = await pool.connect();
      const contender = await pool.connect();
      const observer = await pool.connect();
      let winnerInTransaction = false;
      let contenderInTransaction = false;

      try {
        await winner.query("BEGIN");
        winnerInTransaction = true;
        await winner.query(
          'SELECT "id" FROM "ProcurementRequestItem" WHERE "id" = $1 FOR UPDATE',
          [fixture.requestItemId],
        );

        await contender.query("BEGIN");
        contenderInTransaction = true;
        await contender.query("SET LOCAL statement_timeout = '8s'");
        const contenderPid = await getBackendPid(contender);
        const competingInsert = captureQuery(insertAllocation(contender, fixture, 1, 6));
        await waitForLockWait(observer, contenderPid);

        await insertAllocation(winner, fixture, 0, 6);
        await winner.query("COMMIT");
        winnerInTransaction = false;

        const contenderOutcome = await competingInsert;
        await contender.query("ROLLBACK");
        contenderInTransaction = false;
        expect(contenderOutcome.ok).toBe(false);
        if (contenderOutcome.ok) throw new Error("The competing over-allocation unexpectedly succeeded");
        expect(contenderOutcome.error).toMatchObject({ code: "23514" });

        const state = await observer.query(
          `SELECT COUNT(*) AS allocation_count, COALESCE(SUM("quantity"), 0)::TEXT AS allocated
             FROM "ProcurementAllocation"
            WHERE "organizationId" = $1 AND "procurementRequestItemId" = $2`,
          [fixture.organizationId, fixture.requestItemId],
        );
        expect(state.rows[0]).toEqual({ allocation_count: "1", allocated: "6" });
      } finally {
        if (winnerInTransaction) await winner.query("ROLLBACK").catch(() => undefined);
        if (contenderInTransaction) await contender.query("ROLLBACK").catch(() => undefined);
        winner.release();
        contender.release();
        observer.release();
      }
    });
  });

  it("serializes allocation against generation without losing the waiting allocation", async () => {
    await withCommittedFixture({ allocationQuantities: [4], offerCount: 2 }, async (fixture) => {
      if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");
      const generator = await pool.connect();
      const allocator = await pool.connect();
      const observer = await pool.connect();
      let generatorInTransaction = false;
      let allocatorInTransaction = false;

      try {
        await generator.query("BEGIN");
        generatorInTransaction = true;
        await generator.query(
          'SELECT "id" FROM "ProcurementRequest" WHERE "id" = $1 FOR UPDATE',
          [fixture.requestId],
        );

        await allocator.query("BEGIN");
        allocatorInTransaction = true;
        await allocator.query("SET LOCAL statement_timeout = '8s'");
        const allocatorPid = await getBackendPid(allocator);
        const waitingAllocation = captureQuery(insertAllocation(allocator, fixture, 1, 6));
        await waitForLockWait(observer, allocatorPid);

        await generator.query("SAVEPOINT generation_attempt");
        const generationOutcome = await captureQuery(generator.query(
          'SELECT * FROM "generate_supplier_purchase_orders"($1, $2)',
          [fixture.organizationId, fixture.requestId],
        ));
        await generator.query("ROLLBACK TO SAVEPOINT generation_attempt");
        await generator.query("COMMIT");
        generatorInTransaction = false;

        const allocationOutcome = await waitingAllocation;
        expect(allocationOutcome.ok).toBe(true);
        if (!allocationOutcome.ok) throw allocationOutcome.error;
        await allocator.query("COMMIT");
        allocatorInTransaction = false;

        expect(generationOutcome.ok).toBe(false);
        if (generationOutcome.ok) throw new Error("Generation unexpectedly completed an incompletely allocated request");
        expect(generationOutcome.error).toMatchObject({ code: "23514" });

        const state = await observer.query(
          `SELECT request."status"::TEXT AS status,
                  (SELECT COALESCE(SUM(allocation."quantity"), 0)::TEXT
                     FROM "ProcurementAllocation" allocation
                    WHERE allocation."organizationId" = request."organizationId"
                      AND allocation."procurementRequestItemId" = $2) AS allocated,
                  (SELECT COUNT(*)::TEXT FROM "SupplierPurchaseOrder" purchase_order
                    WHERE purchase_order."organizationId" = request."organizationId"
                      AND purchase_order."procurementRequestId" = request."id") AS orders
             FROM "ProcurementRequest" request
            WHERE request."id" = $1 AND request."organizationId" = $3`,
          [fixture.requestId, fixture.requestItemId, fixture.organizationId],
        );
        expect(state.rows[0]).toEqual({ status: "DRAFT", allocated: "10", orders: "0" });
      } finally {
        if (generatorInTransaction) await generator.query("ROLLBACK").catch(() => undefined);
        if (allocatorInTransaction) await allocator.query("ROLLBACK").catch(() => undefined);
        generator.release();
        allocator.release();
        observer.release();
      }
    });
  });

  it("includes an allocation that commits while generation is waiting on the request lock", async () => {
    await withCommittedFixture({ allocationQuantities: [4], offerCount: 2 }, async (fixture) => {
      if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");
      const allocator = await pool.connect();
      const generator = await pool.connect();
      const observer = await pool.connect();
      let allocatorInTransaction = false;
      let generatorInTransaction = false;

      try {
        await allocator.query("BEGIN");
        allocatorInTransaction = true;
        await allocator.query("SET LOCAL statement_timeout = '8s'");
        await insertAllocation(allocator, fixture, 1, 6);

        await generator.query("BEGIN");
        generatorInTransaction = true;
        await generator.query("SET LOCAL statement_timeout = '8s'");
        const generatorPid = await getBackendPid(generator);
        const generation = captureQuery(generator.query(
          'SELECT * FROM "generate_supplier_purchase_orders"($1, $2)',
          [fixture.organizationId, fixture.requestId],
        ));
        await waitForLockWait(observer, generatorPid);

        await allocator.query("COMMIT");
        allocatorInTransaction = false;
        const generationOutcome = await generation;
        expect(generationOutcome.ok).toBe(true);
        if (!generationOutcome.ok) throw generationOutcome.error;
        await generator.query("COMMIT");
        generatorInTransaction = false;

        expect(generationOutcome.value.rows).toHaveLength(2);
        const state = await observer.query(
          `SELECT request."status"::TEXT AS status,
                  (SELECT COUNT(*)::TEXT FROM "SupplierPurchaseOrder" purchase_order
                    WHERE purchase_order."organizationId" = request."organizationId"
                      AND purchase_order."procurementRequestId" = request."id") AS orders,
                  (SELECT COUNT(*)::TEXT FROM "SupplierPurchaseOrderItem" purchase_order_item
                    WHERE purchase_order_item."organizationId" = request."organizationId"
                      AND purchase_order_item."procurementRequestId" = request."id") AS items,
                  (SELECT COALESCE(SUM(purchase_order_item."quantity"), 0)::TEXT
                     FROM "SupplierPurchaseOrderItem" purchase_order_item
                    WHERE purchase_order_item."organizationId" = request."organizationId"
                      AND purchase_order_item."procurementRequestId" = request."id") AS ordered_quantity
             FROM "ProcurementRequest" request
            WHERE request."id" = $1 AND request."organizationId" = $2`,
          [fixture.requestId, fixture.organizationId],
        );
        expect(state.rows[0]).toEqual({ status: "COMPLETED", orders: "2", items: "2", ordered_quantity: "10" });
      } finally {
        if (allocatorInTransaction) await allocator.query("ROLLBACK").catch(() => undefined);
        if (generatorInTransaction) await generator.query("ROLLBACK").catch(() => undefined);
        allocator.release();
        generator.release();
        observer.release();
      }
    });
  });

  it("serializes a new offer revision with allocation and preserves the selected revision snapshot", async () => {
    await withCommittedFixture({ allocationQuantities: [], offerCount: 1 }, async (fixture) => {
      if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");
      const allocator = await pool.connect();
      const revisionWriter = await pool.connect();
      const observer = await pool.connect();
      let allocatorInTransaction = false;
      let revisionWriterInTransaction = false;

      try {
        await allocator.query("BEGIN");
        allocatorInTransaction = true;
        await allocator.query(
          'SELECT "id" FROM "ProcurementRequestItem" WHERE "id" = $1 FOR UPDATE',
          [fixture.requestItemId],
        );

        await revisionWriter.query("BEGIN");
        revisionWriterInTransaction = true;
        await revisionWriter.query("SET LOCAL statement_timeout = '8s'");
        const revisionWriterPid = await getBackendPid(revisionWriter);
        const revisionInsert = captureQuery(insertOfferRevision(revisionWriter, fixture, 0, 2, 1_100));
        await waitForLockWait(observer, revisionWriterPid);

        await insertAllocation(allocator, fixture, 0, 10);
        await allocator.query("COMMIT");
        allocatorInTransaction = false;

        const revisionOutcome = await revisionInsert;
        expect(revisionOutcome.ok).toBe(true);
        if (!revisionOutcome.ok) throw revisionOutcome.error;
        await revisionWriter.query("COMMIT");
        revisionWriterInTransaction = false;

        const state = await observer.query(
          `SELECT
             (SELECT COUNT(*)::TEXT FROM "OfferRevision" revision
               WHERE revision."organizationId" = $1 AND revision."supplierOfferId" = $2) AS revision_count,
             (SELECT allocation."offerRevisionId" FROM "ProcurementAllocation" allocation
               WHERE allocation."organizationId" = $1 AND allocation."supplierOfferId" = $2) AS selected_revision`,
          [fixture.organizationId, fixture.offerIds[0]],
        );
        expect(state.rows[0]).toEqual({ revision_count: "2", selected_revision: fixture.revisionIds[0] });
      } finally {
        if (allocatorInTransaction) await allocator.query("ROLLBACK").catch(() => undefined);
        if (revisionWriterInTransaction) await revisionWriter.query("ROLLBACK").catch(() => undefined);
        allocator.release();
        revisionWriter.release();
        observer.release();
      }
    });
  });

  it("does not allow a concurrent offer withdrawal to invalidate a committed allocation", async () => {
    await withCommittedFixture({ allocationQuantities: [], offerCount: 1 }, async (fixture) => {
      if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");
      const allocator = await pool.connect();
      const withdrawer = await pool.connect();
      const observer = await pool.connect();
      let allocatorInTransaction = false;
      let withdrawerInTransaction = false;

      try {
        await allocator.query("BEGIN");
        allocatorInTransaction = true;
        await allocator.query("SET LOCAL statement_timeout = '8s'");
        await insertAllocation(allocator, fixture, 0, 10);

        await withdrawer.query("BEGIN");
        withdrawerInTransaction = true;
        await withdrawer.query("SET LOCAL statement_timeout = '8s'");
        const withdrawerPid = await getBackendPid(withdrawer);
        const withdrawal = captureQuery(withdrawer.query(
          `UPDATE "SupplierOffer" SET "status" = 'WITHDRAWN', "updatedAt" = CURRENT_TIMESTAMP
            WHERE "id" = $1 AND "organizationId" = $2`,
          [fixture.offerIds[0], fixture.organizationId],
        ));
        await waitForLockWait(observer, withdrawerPid);

        await allocator.query("COMMIT");
        allocatorInTransaction = false;
        const withdrawalOutcome = await withdrawal;
        await withdrawer.query("ROLLBACK");
        withdrawerInTransaction = false;
        expect(withdrawalOutcome.ok).toBe(false);
        if (withdrawalOutcome.ok) throw new Error("Offer withdrawal unexpectedly succeeded after allocation committed");
        expect(withdrawalOutcome.error).toMatchObject({ code: "23514" });

        const state = await observer.query(
          `SELECT offer."status"::TEXT AS status,
                  (SELECT COUNT(*)::TEXT FROM "ProcurementAllocation" allocation
                    WHERE allocation."supplierOfferId" = offer."id"
                      AND allocation."organizationId" = offer."organizationId") AS allocation_count
             FROM "SupplierOffer" offer
            WHERE offer."id" = $1 AND offer."organizationId" = $2`,
          [fixture.offerIds[0], fixture.organizationId],
        );
        expect(state.rows[0]).toEqual({ status: "ACTIVE", allocation_count: "1" });
      } finally {
        if (allocatorInTransaction) await allocator.query("ROLLBACK").catch(() => undefined);
        if (withdrawerInTransaction) await withdrawer.query("ROLLBACK").catch(() => undefined);
        allocator.release();
        withdrawer.release();
        observer.release();
      }
    });
  });

  it("rejects an allocation when a concurrent withdrawal commits first", async () => {
    await withCommittedFixture({ allocationQuantities: [], offerCount: 1 }, async (fixture) => {
      if (!pool) throw new Error("Local PostgreSQL integration test is not enabled");
      const withdrawer = await pool.connect();
      const allocator = await pool.connect();
      const observer = await pool.connect();
      let withdrawerInTransaction = false;
      let allocatorInTransaction = false;

      try {
        await withdrawer.query("BEGIN");
        withdrawerInTransaction = true;
        await withdrawer.query("SET LOCAL statement_timeout = '8s'");
        await withdrawer.query(
          `UPDATE "SupplierOffer" SET "status" = 'WITHDRAWN', "updatedAt" = CURRENT_TIMESTAMP
            WHERE "id" = $1 AND "organizationId" = $2`,
          [fixture.offerIds[0], fixture.organizationId],
        );

        await allocator.query("BEGIN");
        allocatorInTransaction = true;
        await allocator.query("SET LOCAL statement_timeout = '8s'");
        const allocatorPid = await getBackendPid(allocator);
        const allocationInsert = captureQuery(insertAllocation(allocator, fixture, 0, 10));
        await waitForLockWait(observer, allocatorPid);

        await withdrawer.query("COMMIT");
        withdrawerInTransaction = false;
        const allocationOutcome = await allocationInsert;
        await allocator.query("ROLLBACK");
        allocatorInTransaction = false;
        expect(allocationOutcome.ok).toBe(false);
        if (allocationOutcome.ok) throw new Error("Allocation unexpectedly succeeded after offer withdrawal committed");
        expect(allocationOutcome.error).toMatchObject({ code: "23514" });

        const state = await observer.query(
          `SELECT offer."status"::TEXT AS status,
                  (SELECT COUNT(*)::TEXT FROM "ProcurementAllocation" allocation
                    WHERE allocation."supplierOfferId" = offer."id"
                      AND allocation."organizationId" = offer."organizationId") AS allocation_count
             FROM "SupplierOffer" offer
            WHERE offer."id" = $1 AND offer."organizationId" = $2`,
          [fixture.offerIds[0], fixture.organizationId],
        );
        expect(state.rows[0]).toEqual({ status: "WITHDRAWN", allocation_count: "0" });
      } finally {
        if (withdrawerInTransaction) await withdrawer.query("ROLLBACK").catch(() => undefined);
        if (allocatorInTransaction) await allocator.query("ROLLBACK").catch(() => undefined);
        withdrawer.release();
        allocator.release();
        observer.release();
      }
    });
  });

  it("rolls back every generated order if line insertion fails after headers were written", async () => {
    await withRollback(async (client) => {
      const fixture = await createFixture(client, { allocationQuantities: [4, 6] });
      await client.query(`
        CREATE FUNCTION "test_fail_supplier_purchase_order_item_insert"()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        AS $$
        BEGIN
          RAISE EXCEPTION 'Injected failure while inserting supplier purchase order lines.'
            USING ERRCODE = '23514';
        END;
        $$;
      `);
      await client.query(`
        CREATE TRIGGER "test_fail_supplier_purchase_order_item_insert"
        BEFORE INSERT ON "SupplierPurchaseOrderItem"
        FOR EACH ROW
        WHEN (NEW."organizationId" = '${fixture.organizationId}')
        EXECUTE FUNCTION "test_fail_supplier_purchase_order_item_insert"();
      `);

      await client.query("SAVEPOINT injected_generation_failure");
      const outcome = await captureQuery(client.query(
        'SELECT * FROM "generate_supplier_purchase_orders"($1, $2)',
        [fixture.organizationId, fixture.requestId],
      ));
      await client.query("ROLLBACK TO SAVEPOINT injected_generation_failure");
      expect(outcome.ok).toBe(false);
      if (outcome.ok) throw new Error("Fault-injected purchase order generation unexpectedly succeeded");
      expect(outcome.error).toMatchObject({ code: "23514" });

      const state = await client.query(
        `SELECT request."status"::TEXT AS status,
                (SELECT COUNT(*)::TEXT FROM "SupplierPurchaseOrder" purchase_order
                  WHERE purchase_order."organizationId" = request."organizationId"
                    AND purchase_order."procurementRequestId" = request."id") AS orders,
                (SELECT COUNT(*)::TEXT FROM "SupplierPurchaseOrderItem" purchase_order_item
                  WHERE purchase_order_item."organizationId" = request."organizationId"
                    AND purchase_order_item."procurementRequestId" = request."id") AS items
           FROM "ProcurementRequest" request
          WHERE request."id" = $1 AND request."organizationId" = $2`,
        [fixture.requestId, fixture.organizationId],
      );
      expect(state.rows[0]).toEqual({ status: "DRAFT", orders: "0", items: "0" });
    });
  });

});
