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

// The test writes temporary rows and rolls them back. It deliberately refuses
// to connect to Neon, Production, or any database other than the local test DB.
const pool = isLocalProcurementDatabase && databaseUrl
  ? new Pool({ connectionString: databaseUrl, max: 4 })
  : null;

interface FixtureOptions {
  allocationQuantities: number[];
  compatibility?: "CONFIRMED" | "REVIEW_REQUIRED";
}

interface ProcurementFixture {
  organizationId: string;
  requestId: string;
  supplierIds: string[];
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

  for (const [index, quantity] of options.allocationQuantities.entries()) {
    const supplierId = randomUUID();
    const offerId = randomUUID();
    const revisionId = randomUUID();
    const allocationId = randomUUID();
    supplierIds.push(supplierId);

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

    await client.query(
      `INSERT INTO "ProcurementAllocation" (
         "id", "organizationId", "procurementRequestItemId", "supplierOfferId",
         "supplierOfferItemId", "supplierOfferOrganizationId", "offerRevisionId",
         "revisionSupplierOfferId", "revisionOrganizationId", "quantity", "updatedAt"
       ) VALUES ($1, $2, $3, $4, $3, $2, $5, $4, $2, $6, CURRENT_TIMESTAMP)`,
      [allocationId, organizationId, requestItemId, offerId, revisionId, quantity],
    );
  }

  return { organizationId, requestId, supplierIds, sourceItemId };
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
      await client.query(
        `UPDATE "SupplierPurchaseOrder" SET "status" = 'FULFILLED' WHERE "id" = $1`,
        [purchaseOrderId],
      );
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    });
  });
});
