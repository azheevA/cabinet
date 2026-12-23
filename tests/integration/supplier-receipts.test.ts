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

// This suite refuses Neon, Production and every database except the local test DB.
const pool = isLocalProcurementDatabase && databaseUrl
  ? new Pool({ connectionString: databaseUrl, max: 2 })
  : null;

interface PurchaseOrderFixture {
  organizationId: string;
  purchaseOrderId: string;
  purchaseOrderItemId: string;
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

async function createPurchaseOrderFixture(client: PoolClient): Promise<PurchaseOrderFixture> {
  const organizationId = randomUUID();
  const orderId = randomUUID();
  const sourceItemId = randomUUID();
  const requestId = randomUUID();
  const requestItemId = randomUUID();
  const supplierId = randomUUID();
  const offerId = randomUUID();
  const revisionId = randomUUID();
  const allocationId = randomUUID();

  await client.query(
    `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
     VALUES ($1, $2, false, CURRENT_TIMESTAMP)`,
    [organizationId, `Receipt integration ${organizationId.slice(0, 8)}`],
  );
  await client.query(
    `INSERT INTO "Order" (
       "id", "number", "paymentStatus", "processingStatus", "currency", "processedCount",
       "totalCount", "totalKopecks", "processingNote", "organizationId", "updatedAt"
     ) VALUES ($1, $2, 'UNPAID', 'RECEIVED', 'RUB', 0, 1, 0, 'receipt integration', $3, CURRENT_TIMESTAMP)`,
    [orderId, `RCV-IT-${randomUUID()}`, organizationId],
  );
  await client.query(
    `INSERT INTO "OrderItem" (
       "id", "orderId", "position", "clientName", "quantity", "unit", "status"
     ) VALUES ($1, $2, 1, 'Receipt test product', 10, 'шт', 'MATCHED')`,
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
     ) VALUES ($1, $2, $3, $4, $4, $5, 1, 'Receipt test product', 10, 'шт')`,
    [requestItemId, organizationId, requestId, orderId, sourceItemId],
  );
  await client.query(
    `INSERT INTO "Supplier" (
       "id", "organizationId", "name", "inn", "kpp", "address", "email", "phone", "updatedAt"
     ) VALUES ($1, $2, 'Receipt integration supplier', '7700000001', '770001001',
              'Test address', 'receipt-supplier@example.test', '+70000000000', CURRENT_TIMESTAMP)`,
    [supplierId, organizationId],
  );
  await client.query(
    `INSERT INTO "SupplierOffer" (
       "id", "organizationId", "procurementRequestItemId", "requestItemOrganizationId",
       "supplierId", "supplierOrganizationId", "status", "updatedAt"
     ) VALUES ($1, $2, $3, $2, $4, $2, 'ACTIVE', CURRENT_TIMESTAMP)`,
    [offerId, organizationId, requestItemId, supplierId],
  );
  await client.query(
    `INSERT INTO "OfferRevision" (
       "id", "organizationId", "supplierOfferId", "supplierOfferOrganizationId",
       "revisionNumber", "productName", "supplierSku", "unitPriceKopecks",
       "availableQuantity", "minOrderQuantity", "shippingEta", "validityDays",
       "compatibility", "recommendation"
     ) VALUES ($1, $2, $3, $2, 1, 'Receipt supplier product', 'RCV-SKU', 1250,
              100, 1, '2 рабочих дня', NULL, 'CONFIRMED', NULL)`,
    [revisionId, organizationId, offerId],
  );
  await client.query(
    `INSERT INTO "ProcurementAllocation" (
       "id", "organizationId", "procurementRequestItemId", "supplierOfferId",
       "supplierOfferItemId", "supplierOfferOrganizationId", "offerRevisionId",
       "revisionSupplierOfferId", "revisionOrganizationId", "quantity", "updatedAt"
     ) VALUES ($1, $2, $3, $4, $3, $2, $5, $4, $2, 10, CURRENT_TIMESTAMP)`,
    [allocationId, organizationId, requestItemId, offerId, revisionId],
  );

  const generated = await client.query(
    `SELECT * FROM "generate_supplier_purchase_orders"($1, $2)`,
    [organizationId, requestId],
  );
  if (generated.rows.length !== 1) throw new Error("Expected exactly one generated supplier purchase order");

  const purchaseOrderId = generated.rows[0].purchaseOrderId as string;
  const line = await client.query(
    `SELECT "id" FROM "SupplierPurchaseOrderItem"
      WHERE "organizationId" = $1 AND "supplierPurchaseOrderId" = $2`,
    [organizationId, purchaseOrderId],
  );
  if (line.rows.length !== 1) throw new Error("Expected exactly one supplier purchase-order item");

  return {
    organizationId,
    purchaseOrderId,
    purchaseOrderItemId: line.rows[0].id as string,
  };
}

async function acknowledgePurchaseOrder(
  client: PoolClient,
  fixture: PurchaseOrderFixture,
  actorReference = "integration:user-1",
): Promise<void> {
  await client.query(
    `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'ISSUED', $3, $4, $5)`,
    [fixture.organizationId, fixture.purchaseOrderId, actorReference, "Sent to supplier", "issue-1"],
  );
  await client.query(
    `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'ACKNOWLEDGED', $3, $4, $5)`,
    [fixture.organizationId, fixture.purchaseOrderId, actorReference, "Supplier confirmed", "ack-1"],
  );
}

interface ReceiptFixture {
  id: string;
  receiptNumber: string;
  itemId: string;
}

async function createReceipt(
  client: PoolClient,
  fixture: PurchaseOrderFixture,
  options: {
    idempotencyKey: string;
    expectedQuantity: number;
    receivedQuantity: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
  },
): Promise<ReceiptFixture> {
  const receipt = await client.query(
    `SELECT * FROM "create_supplier_receipt"($1, $2, $3)`,
    [fixture.organizationId, fixture.purchaseOrderId, options.idempotencyKey],
  );
  if (!receipt.rows[0]?.created) throw new Error("Expected a newly created supplier receipt");
  const receiptId = receipt.rows[0].receiptId as string;
  const itemId = randomUUID();
  await client.query(
    `INSERT INTO "SupplierReceiptItem" (
       "id", "organizationId", "supplierReceiptId", "supplierPurchaseOrderId",
       "supplierPurchaseOrderItemId", "expectedQuantity", "receivedQuantity",
       "acceptedQuantity", "rejectedQuantity"
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      itemId,
      fixture.organizationId,
      receiptId,
      fixture.purchaseOrderId,
      fixture.purchaseOrderItemId,
      options.expectedQuantity,
      options.receivedQuantity,
      options.acceptedQuantity,
      options.rejectedQuantity,
    ],
  );
  return { id: receiptId, receiptNumber: receipt.rows[0].receiptNumber as string, itemId };
}

async function addDiscrepancy(
  client: PoolClient,
  fixture: PurchaseOrderFixture,
  receipt: ReceiptFixture,
  kind: "SHORTAGE" | "DAMAGE" | "QUALITY" | "WRONG_ITEM" | "OTHER",
  quantity: number,
  description = `Integration discrepancy ${kind.toLowerCase()}`,
): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO "SupplierDiscrepancy" (
       "id", "organizationId", "supplierReceiptId", "supplierPurchaseOrderId",
       "supplierReceiptItemId", "kind", "quantity", "description", "updatedAt"
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)`,
    [id, fixture.organizationId, receipt.id, fixture.purchaseOrderId, receipt.itemId, kind, quantity, description],
  );
  return id;
}

async function postReceipt(
  client: PoolClient,
  fixture: PurchaseOrderFixture,
  receiptId: string,
): Promise<Record<string, unknown>> {
  const result = await client.query(
    `SELECT * FROM "post_supplier_receipt"($1, $2, $3, $4, $5)`,
    [fixture.organizationId, receiptId, "integration:receiver-1", "Goods inspected", `receipt-${receiptId}`],
  );
  return result.rows[0] as Record<string, unknown>;
}

const databaseDescribe = describe.skipIf(!pool);

databaseDescribe("PostgreSQL supplier receipt lifecycle", () => {
  afterAll(async () => {
    await pool?.end();
  });

  it("records immutable purchase-order creation, issue, acknowledgement and supplier-reference events", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);

      const created = await client.query(
        `SELECT "eventType"::TEXT AS "eventType", "toStatus"::TEXT AS "toStatus"
           FROM "SupplierPurchaseOrderEvent"
          WHERE "organizationId" = $1 AND "supplierPurchaseOrderId" = $2`,
        [fixture.organizationId, fixture.purchaseOrderId],
      );
      expect(created.rows).toEqual([{ eventType: "CREATED", toStatus: "DRAFT" }]);

      await acknowledgePurchaseOrder(client, fixture, "integration:buyer-17");
      await client.query(
        `UPDATE "SupplierPurchaseOrder"
            SET "supplierReference" = 'SUP-EXT-1001', "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = $1 AND "organizationId" = $2`,
        [fixture.purchaseOrderId, fixture.organizationId],
      );

      const events = await client.query(
        `SELECT "eventType"::TEXT AS "eventType", "fromStatus"::TEXT AS "fromStatus",
                "toStatus"::TEXT AS "toStatus", "actorReference", "reason", "correlationId"
           FROM "SupplierPurchaseOrderEvent"
          WHERE "organizationId" = $1 AND "supplierPurchaseOrderId" = $2
          ORDER BY "occurredAt", "id"`,
        [fixture.organizationId, fixture.purchaseOrderId],
      );
      expect(events.rows.map((row) => row.eventType).sort()).toEqual([
        "ACKNOWLEDGED",
        "CREATED",
        "ISSUED",
        "SUPPLIER_REFERENCE_RECORDED",
      ].sort());
      const issuedEvent = events.rows.find((row) => row.eventType === "ISSUED");
      const acknowledgedEvent = events.rows.find((row) => row.eventType === "ACKNOWLEDGED");
      expect(issuedEvent).toMatchObject({
        fromStatus: "DRAFT",
        toStatus: "ISSUED",
        actorReference: "integration:buyer-17",
        reason: "Sent to supplier",
        correlationId: "issue-1",
      });
      expect(acknowledgedEvent).toMatchObject({
        fromStatus: "ISSUED",
        toStatus: "ACKNOWLEDGED",
        actorReference: "integration:buyer-17",
        reason: "Supplier confirmed",
        correlationId: "ack-1",
      });

      await client.query("SAVEPOINT supplier_reference_immutable");
      await expect(
        client.query(
          `UPDATE "SupplierPurchaseOrder" SET "supplierReference" = 'SUP-EXT-TAMPERED'
            WHERE "id" = $1 AND "organizationId" = $2`,
          [fixture.purchaseOrderId, fixture.organizationId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT supplier_reference_immutable");

      await client.query("SAVEPOINT event_append_only");
      await expect(
        client.query(
          `UPDATE "SupplierPurchaseOrderEvent" SET "reason" = 'tampered'
            WHERE "organizationId" = $1 AND "supplierPurchaseOrderId" = $2`,
          [fixture.organizationId, fixture.purchaseOrderId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT event_append_only");
    });
  });

  it("does not allow fulfillment status without posted receipt quantities", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);
      await acknowledgePurchaseOrder(client, fixture);

      await client.query("SAVEPOINT no_partial_without_receipt");
      await expect(
        client.query(
          `UPDATE "SupplierPurchaseOrder" SET "status" = 'PARTIALLY_FULFILLED'
            WHERE "id" = $1 AND "organizationId" = $2`,
          [fixture.purchaseOrderId, fixture.organizationId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT no_partial_without_receipt");

      await client.query("SAVEPOINT no_fulfilled_without_receipt");
      await expect(
        client.query(
          `UPDATE "SupplierPurchaseOrder" SET "status" = 'FULFILLED'
            WHERE "id" = $1 AND "organizationId" = $2`,
          [fixture.purchaseOrderId, fixture.organizationId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT no_fulfilled_without_receipt");

      const state = await client.query(
        `SELECT "status"::TEXT AS status FROM "SupplierPurchaseOrder"
          WHERE "id" = $1 AND "organizationId" = $2`,
        [fixture.purchaseOrderId, fixture.organizationId],
      );
      expect(state.rows[0].status).toBe("ACKNOWLEDGED");
    });
  });

  it("posts a partial receipt, records shortage and damage, and is idempotent on retry", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);
      await acknowledgePurchaseOrder(client, fixture);

      await client.query("SAVEPOINT cannot_insert_posted_receipt_directly");
      await expect(
        client.query(
          `INSERT INTO "SupplierReceipt" (
             "id", "organizationId", "supplierPurchaseOrderId", "idempotencyKey",
             "status", "postedAt", "updatedAt"
           ) VALUES ($1, $2, $3, $4, 'POSTED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [randomUUID(), fixture.organizationId, fixture.purchaseOrderId, "direct-post-forbidden"],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT cannot_insert_posted_receipt_directly");

      const receipt = await createReceipt(client, fixture, {
        idempotencyKey: "partial-receipt-1",
        expectedQuantity: 6,
        receivedQuantity: 5,
        acceptedQuantity: 4,
        rejectedQuantity: 1,
      });
      const createRetry = await client.query(
        `SELECT * FROM "create_supplier_receipt"($1, $2, $3)`,
        [fixture.organizationId, fixture.purchaseOrderId, "partial-receipt-1"],
      );
      expect(createRetry.rows[0]).toMatchObject({
        receiptId: receipt.id,
        receiptNumber: receipt.receiptNumber,
        receiptStatus: "DRAFT",
        created: false,
      });
      await addDiscrepancy(client, fixture, receipt, "SHORTAGE", 1);
      await addDiscrepancy(client, fixture, receipt, "DAMAGE", 1);

      const firstPost = await postReceipt(client, fixture, receipt.id);
      expect(firstPost).toMatchObject({
        receiptId: receipt.id,
        receiptNumber: receipt.receiptNumber,
        receiptStatus: "POSTED",
        purchaseOrderStatus: "PARTIALLY_FULFILLED",
      });

      const retryPost = await postReceipt(client, fixture, receipt.id);
      expect(retryPost).toEqual(firstPost);

      const state = await client.query(
        `SELECT purchase_order."status"::TEXT AS "purchaseOrderStatus",
                receipt."status"::TEXT AS "receiptStatus",
                (SELECT COALESCE(SUM(receipt_item."receivedQuantity"), 0)::TEXT
                   FROM "SupplierReceiptItem" receipt_item
                   JOIN "SupplierReceipt" posted_receipt
                     ON posted_receipt."id" = receipt_item."supplierReceiptId"
                    AND posted_receipt."organizationId" = receipt_item."organizationId"
                  WHERE receipt_item."supplierPurchaseOrderId" = purchase_order."id"
                    AND receipt_item."organizationId" = purchase_order."organizationId"
                    AND posted_receipt."status" = 'POSTED') AS "receivedQuantity",
                (SELECT COUNT(*)::TEXT FROM "SupplierPurchaseOrderEvent" event
                  WHERE event."supplierReceiptId" = receipt."id" AND event."eventType" = 'RECEIPT_POSTED') AS "receiptEvents"
           FROM "SupplierPurchaseOrder" purchase_order
           JOIN "SupplierReceipt" receipt
             ON receipt."supplierPurchaseOrderId" = purchase_order."id"
            AND receipt."organizationId" = purchase_order."organizationId"
          WHERE purchase_order."id" = $1 AND purchase_order."organizationId" = $2`,
        [fixture.purchaseOrderId, fixture.organizationId],
      );
      expect(state.rows[0]).toEqual({
        purchaseOrderStatus: "PARTIALLY_FULFILLED",
        receiptStatus: "POSTED",
        receivedQuantity: "5",
        receiptEvents: "1",
      });
      const receiptTimeline = await client.query(
        `SELECT "eventType"::TEXT AS "eventType", COUNT(*)::TEXT AS "eventCount"
           FROM "SupplierPurchaseOrderEvent"
          WHERE "supplierReceiptId" = $1
          GROUP BY "eventType"`,
        [receipt.id],
      );
      expect(receiptTimeline.rows.sort((a, b) => a.eventType.localeCompare(b.eventType))).toEqual([
        { eventType: "DISCREPANCY_RECORDED", eventCount: "2" },
        { eventType: "RECEIPT_CREATED", eventCount: "1" },
        { eventType: "RECEIPT_POSTED", eventCount: "1" },
      ]);
    });
  });

  it("derives FULFILLED only after cumulative posted receipts cover every ordered unit", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);
      await acknowledgePurchaseOrder(client, fixture);

      const firstReceipt = await createReceipt(client, fixture, {
        idempotencyKey: "full-receipt-part-1",
        expectedQuantity: 6,
        receivedQuantity: 6,
        acceptedQuantity: 6,
        rejectedQuantity: 0,
      });
      const firstPost = await postReceipt(client, fixture, firstReceipt.id);
      expect(firstPost.purchaseOrderStatus).toBe("PARTIALLY_FULFILLED");

      const outstandingDraft = await client.query(
        `SELECT * FROM "create_supplier_receipt"($1, $2, $3)`,
        [fixture.organizationId, fixture.purchaseOrderId, "stale-draft-before-fulfillment"],
      );
      const outstandingDraftId = outstandingDraft.rows[0].receiptId as string;

      const secondReceipt = await createReceipt(client, fixture, {
        idempotencyKey: "full-receipt-part-2",
        expectedQuantity: 4,
        receivedQuantity: 4,
        acceptedQuantity: 3,
        rejectedQuantity: 1,
      });
      await addDiscrepancy(client, fixture, secondReceipt, "DAMAGE", 1);

      await client.query("SAVEPOINT open_draft_blocks_fulfillment");
      await expect(postReceipt(client, fixture, secondReceipt.id)).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT open_draft_blocks_fulfillment");

      await client.query(
        `SELECT * FROM "void_supplier_receipt"($1, $2, $3, $4, $5)`,
        [fixture.organizationId, outstandingDraftId, "integration:receiver-1", "Stale draft is no longer needed", "void-stale-draft"],
      );
      const secondPost = await postReceipt(client, fixture, secondReceipt.id);
      expect(secondPost.purchaseOrderStatus).toBe("FULFILLED");

      const state = await client.query(
        `SELECT purchase_order."status"::TEXT AS status,
                (SELECT SUM(receipt_item."receivedQuantity")::TEXT
                   FROM "SupplierReceiptItem" receipt_item
                   JOIN "SupplierReceipt" receipt ON receipt."id" = receipt_item."supplierReceiptId"
                  WHERE receipt_item."supplierPurchaseOrderId" = purchase_order."id"
                    AND receipt_item."organizationId" = purchase_order."organizationId"
                    AND receipt."status" = 'POSTED') AS "receivedQuantity"
           FROM "SupplierPurchaseOrder" purchase_order
          WHERE purchase_order."id" = $1 AND purchase_order."organizationId" = $2`,
        [fixture.purchaseOrderId, fixture.organizationId],
      );
      expect(state.rows[0]).toEqual({ status: "FULFILLED", receivedQuantity: "10" });
    });
  });

  it("requires a shortage discrepancy to reconcile expected and received quantities", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);
      await acknowledgePurchaseOrder(client, fixture);
      const receipt = await createReceipt(client, fixture, {
        idempotencyKey: "shortage-needs-discrepancy",
        expectedQuantity: 6,
        receivedQuantity: 5,
        acceptedQuantity: 5,
        rejectedQuantity: 0,
      });

      await client.query("SAVEPOINT missing_shortage_discrepancy");
      await expect(postReceipt(client, fixture, receipt.id)).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT missing_shortage_discrepancy");

      await addDiscrepancy(client, fixture, receipt, "SHORTAGE", 1);
      const posted = await postReceipt(client, fixture, receipt.id);
      expect(posted).toMatchObject({ receiptStatus: "POSTED", purchaseOrderStatus: "PARTIALLY_FULFILLED" });
    });
  });

  it("rejects receipt quantities above the remaining ordered balance", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);
      await acknowledgePurchaseOrder(client, fixture);
      const firstReceipt = await createReceipt(client, fixture, {
        idempotencyKey: "over-receipt-first",
        expectedQuantity: 6,
        receivedQuantity: 6,
        acceptedQuantity: 6,
        rejectedQuantity: 0,
      });
      await postReceipt(client, fixture, firstReceipt.id);

      const secondReceipt = await createReceipt(client, fixture, {
        idempotencyKey: "over-receipt-second",
        expectedQuantity: 5,
        receivedQuantity: 5,
        acceptedQuantity: 5,
        rejectedQuantity: 0,
      });
      await client.query("SAVEPOINT over_receipt");
      await expect(postReceipt(client, fixture, secondReceipt.id)).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT over_receipt");

      const state = await client.query(
        `SELECT receipt."status"::TEXT AS "receiptStatus", purchase_order."status"::TEXT AS "purchaseOrderStatus"
           FROM "SupplierReceipt" receipt
           JOIN "SupplierPurchaseOrder" purchase_order
             ON purchase_order."id" = receipt."supplierPurchaseOrderId"
            AND purchase_order."organizationId" = receipt."organizationId"
          WHERE receipt."id" = $1 AND receipt."organizationId" = $2`,
        [secondReceipt.id, fixture.organizationId],
      );
      expect(state.rows[0]).toEqual({ receiptStatus: "DRAFT", purchaseOrderStatus: "PARTIALLY_FULFILLED" });
    });
  });

  it("locks posted receipt facts while allowing one audited discrepancy resolution", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);
      await acknowledgePurchaseOrder(client, fixture);
      const receipt = await createReceipt(client, fixture, {
        idempotencyKey: "posted-receipt-immutable",
        expectedQuantity: 2,
        receivedQuantity: 2,
        acceptedQuantity: 1,
        rejectedQuantity: 1,
      });
      const discrepancyId = await addDiscrepancy(client, fixture, receipt, "DAMAGE", 1);
      await postReceipt(client, fixture, receipt.id);
      const draftDestination = await createReceipt(client, fixture, {
        idempotencyKey: "posted-receipt-reparent-destination",
        expectedQuantity: 1,
        receivedQuantity: 1,
        acceptedQuantity: 1,
        rejectedQuantity: 0,
      });

      await client.query("SAVEPOINT posted_receipt_header_immutable");
      await expect(
        client.query(
          `UPDATE "SupplierReceipt" SET "note" = 'tampered' WHERE "id" = $1`,
          [receipt.id],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT posted_receipt_header_immutable");

      await client.query("SAVEPOINT posted_receipt_item_immutable");
      await expect(
        client.query(
          `UPDATE "SupplierReceiptItem" SET "receivedQuantity" = 1 WHERE "id" = $1`,
          [receipt.itemId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT posted_receipt_item_immutable");

      await client.query("SAVEPOINT posted_receipt_item_cannot_be_reparented");
      await expect(
        client.query(
          `UPDATE "SupplierReceiptItem" SET "supplierReceiptId" = $1 WHERE "id" = $2`,
          [draftDestination.id, receipt.itemId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT posted_receipt_item_cannot_be_reparented");

      await client.query("SAVEPOINT posted_discrepancy_facts_immutable");
      await expect(
        client.query(
          `UPDATE "SupplierDiscrepancy" SET "description" = 'tampered' WHERE "id" = $1`,
          [discrepancyId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT posted_discrepancy_facts_immutable");

      await client.query("SAVEPOINT posted_discrepancy_cannot_be_reparented");
      await expect(
        client.query(
          `UPDATE "SupplierDiscrepancy"
              SET "supplierReceiptId" = $1, "supplierReceiptItemId" = $2
            WHERE "id" = $3`,
          [draftDestination.id, draftDestination.itemId, discrepancyId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT posted_discrepancy_cannot_be_reparented");

      await client.query(
        `UPDATE "SupplierDiscrepancy"
            SET "status" = 'RESOLVED', "resolutionNote" = 'Supplier issued a credit note',
                "resolvedAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = $1 AND "organizationId" = $2`,
        [discrepancyId, fixture.organizationId],
      );

      const resolutionEvent = await client.query(
        `SELECT "eventType"::TEXT AS "eventType", "metadata"->>'discrepancyId' AS "discrepancyId"
           FROM "SupplierPurchaseOrderEvent"
          WHERE "supplierReceiptId" = $1 AND "eventType" = 'DISCREPANCY_RESOLVED'`,
        [receipt.id],
      );
      expect(resolutionEvent.rows).toEqual([
        { eventType: "DISCREPANCY_RESOLVED", discrepancyId },
      ]);

      await client.query("SAVEPOINT discrepancy_cannot_reopen");
      await expect(
        client.query(
          `UPDATE "SupplierDiscrepancy" SET "status" = 'OPEN', "resolutionNote" = NULL, "resolvedAt" = NULL
            WHERE "id" = $1`,
          [discrepancyId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT discrepancy_cannot_reopen");

      const voidedDiscrepancyId = await addDiscrepancy(client, fixture, draftDestination, "OTHER", 1);
      await client.query(
        `SELECT * FROM "void_supplier_receipt"($1, $2, $3, $4, $5)`,
        [fixture.organizationId, draftDestination.id, "integration:receiver-1", "Void draft with discrepancy", "void-draft-with-discrepancy"],
      );
      await client.query("SAVEPOINT voided_discrepancy_cannot_be_resolved");
      await expect(
        client.query(
          `UPDATE "SupplierDiscrepancy"
              SET "status" = 'RESOLVED', "resolutionNote" = 'Not applicable',
                  "resolvedAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
            WHERE "id" = $1 AND "organizationId" = $2`,
          [voidedDiscrepancyId, fixture.organizationId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT voided_discrepancy_cannot_be_resolved");
    });
  });

  it("enforces tenant-safe receipt lines and organization-scoped idempotency keys", async () => {
    await withRollback(async (client) => {
      const first = await createPurchaseOrderFixture(client);
      const second = await createPurchaseOrderFixture(client);
      await acknowledgePurchaseOrder(client, first);
      await acknowledgePurchaseOrder(client, second);
      const receipt = await createReceipt(client, first, {
        idempotencyKey: "tenant-idempotency-key",
        expectedQuantity: 2,
        receivedQuantity: 2,
        acceptedQuantity: 2,
        rejectedQuantity: 0,
      });
      const otherTenantReceipt = await createReceipt(client, second, {
        idempotencyKey: "tenant-idempotency-key",
        expectedQuantity: 2,
        receivedQuantity: 2,
        acceptedQuantity: 2,
        rejectedQuantity: 0,
      });
      expect(otherTenantReceipt.id).not.toBe(receipt.id);

      await client.query("SAVEPOINT duplicate_receipt_key");
      await expect(
        client.query(
          `INSERT INTO "SupplierReceipt" (
             "id", "organizationId", "supplierPurchaseOrderId", "idempotencyKey", "updatedAt"
           ) VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
          [randomUUID(), first.organizationId, first.purchaseOrderId, "tenant-idempotency-key"],
        ),
      ).rejects.toMatchObject({ code: "23505" });
      await client.query("ROLLBACK TO SAVEPOINT duplicate_receipt_key");

      await client.query("SAVEPOINT cross_tenant_receipt_item");
      await expect(
        client.query(
          `INSERT INTO "SupplierReceiptItem" (
             "id", "organizationId", "supplierReceiptId", "supplierPurchaseOrderId",
             "supplierPurchaseOrderItemId", "expectedQuantity", "receivedQuantity",
             "acceptedQuantity", "rejectedQuantity"
           ) VALUES ($1, $2, $3, $4, $5, 1, 1, 1, 0)`,
          [randomUUID(), first.organizationId, receipt.id, first.purchaseOrderId, second.purchaseOrderItemId],
        ),
      ).rejects.toMatchObject({ code: "23503" });
      await client.query("ROLLBACK TO SAVEPOINT cross_tenant_receipt_item");
    });
  });

  it("requires a cancellation reason, blocks cancellation with draft receipts and keeps cancellation terminal", async () => {
    await withRollback(async (client) => {
      const fixture = await createPurchaseOrderFixture(client);
      await client.query("SAVEPOINT cancellation_reason_trigger_required");
      await expect(
        client.query(
          `UPDATE "SupplierPurchaseOrder" SET "status" = 'CANCELLED'
            WHERE "id" = $1 AND "organizationId" = $2`,
          [fixture.purchaseOrderId, fixture.organizationId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT cancellation_reason_trigger_required");

      await client.query("SAVEPOINT cancellation_reason_required");
      await expect(
        client.query(
          `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'CANCELLED', $3, NULL, $4)`,
          [fixture.organizationId, fixture.purchaseOrderId, "integration:buyer-17", "cancel-no-reason"],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT cancellation_reason_required");

      await acknowledgePurchaseOrder(client, fixture);
      const receipt = await createReceipt(client, fixture, {
        idempotencyKey: "draft-blocks-cancel",
        expectedQuantity: 2,
        receivedQuantity: 2,
        acceptedQuantity: 2,
        rejectedQuantity: 0,
      });

      await client.query("SAVEPOINT draft_receipt_blocks_cancel");
      await expect(
        client.query(
          `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'CANCELLED', $3, $4, $5)`,
          [fixture.organizationId, fixture.purchaseOrderId, "integration:buyer-17", "Supplier cancelled remaining balance", "cancel-blocked"],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT draft_receipt_blocks_cancel");

      const voided = await client.query(
        `SELECT * FROM "void_supplier_receipt"($1, $2, $3, $4, $5)`,
        [fixture.organizationId, receipt.id, "integration:buyer-17", "Draft receipt entered in error", "void-draft-1"],
      );
      expect(voided.rows[0].receiptStatus).toBe("VOIDED");

      const cancelled = await client.query(
        `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'CANCELLED', $3, $4, $5)`,
        [fixture.organizationId, fixture.purchaseOrderId, "integration:buyer-17", "Supplier cancelled remaining balance", "cancel-1"],
      );
      expect(cancelled.rows[0].status).toBe("CANCELLED");

      await client.query("SAVEPOINT cancelled_cannot_reissue");
      await expect(
        client.query(
          `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'ISSUED', $3, $4, $5)`,
          [fixture.organizationId, fixture.purchaseOrderId, "integration:buyer-17", "Retry issue", "reissue"],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("ROLLBACK TO SAVEPOINT cancelled_cannot_reissue");
    });
  });
});
