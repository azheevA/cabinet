import "dotenv/config";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
let isLocalDatabase = false;
if (databaseUrl) {
  try {
    const parsedUrl = new URL(databaseUrl);
    isLocalDatabase =
      (parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1") &&
      parsedUrl.port === "5734" &&
      parsedUrl.pathname === "/buyer_cabinet";
  } catch {
    isLocalDatabase = false;
  }
}

// This suite invokes the real Route Handlers and refuses Neon/Preview/Production.
const pool = isLocalDatabase && databaseUrl ? new Pool({ connectionString: databaseUrl, max: 3 }) : null;

const ids = {
  organizationId: randomUUID(),
  orderId: randomUUID(),
  sourceItemId: randomUUID(),
  requestId: randomUUID(),
  requestItemId: randomUUID(),
  supplierId: randomUUID(),
  offerId: randomUUID(),
  revisionId: randomUUID(),
  allocationId: randomUUID(),
  userId: randomUUID(),
  membershipId: randomUUID(),
  sessionId: randomUUID(),
  purchaseOrderId: "",
  purchaseOrderItemId: "",
  token: randomBytes(32).toString("base64url"),
};
const tokenHash = createHash("sha256").update(ids.token, "utf8").digest("hex");
const cookieName = process.env.NODE_ENV === "production"
  ? "__Host-buyer_cabinet_session"
  : "buyer_cabinet_session";
const cookie = `${cookieName}=${ids.token}`;

let createReceipt: typeof import("../../app/api/procurement/purchase-orders/[purchaseOrderId]/receipts/route").POST;
let listReceipts: typeof import("../../app/api/procurement/purchase-orders/[purchaseOrderId]/receipts/route").GET;
let createDiscrepancy: typeof import("../../app/api/procurement/receipts/[receiptId]/discrepancies/route").POST;
let removeDiscrepancy: typeof import("../../app/api/procurement/discrepancies/[discrepancyId]/route").DELETE;
let resolveDiscrepancy: typeof import("../../app/api/procurement/discrepancies/[discrepancyId]/route").PATCH;
let postReceipt: typeof import("../../app/api/procurement/receipts/[receiptId]/post/route").POST;
let voidReceipt: typeof import("../../app/api/procurement/receipts/[receiptId]/void/route").POST;
let updateReceiptItem: typeof import("../../app/api/procurement/receipts/[receiptId]/items/[receiptItemId]/route").PATCH;
let removeReceiptItem: typeof import("../../app/api/procurement/receipts/[receiptId]/items/[receiptItemId]/route").DELETE;
let addReceiptItem: typeof import("../../app/api/procurement/receipts/[receiptId]/items/route").POST;
let listEvents: typeof import("../../app/api/procurement/purchase-orders/[purchaseOrderId]/events/route").GET;

function apiRequest(path: string, method = "GET", body?: Record<string, unknown>): Request {
  const headers = new Headers({
    cookie,
    origin: "http://localhost:3000",
    host: "localhost:3000",
  });
  if (body) headers.set("content-type", "application/json");
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function createFixtures(): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
       VALUES ($1, 'Receipt API integration tenant', false, CURRENT_TIMESTAMP)`,
      [ids.organizationId],
    );
    await client.query(
      `INSERT INTO "User" ("id", "email", "name", "passwordHash", "status", "updatedAt")
       VALUES ($1, $2, 'Receipt API manager', 'scrypt$integration-placeholder', 'ACTIVE', CURRENT_TIMESTAMP)`,
      [ids.userId, `receipt-api-${randomUUID()}@example.test`],
    );
    await client.query(
      `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "status", "updatedAt")
       VALUES ($1, $2, $3, 'PROCUREMENT_MANAGER', 'ACTIVE', CURRENT_TIMESTAMP)`,
      [ids.membershipId, ids.organizationId, ids.userId],
    );
    await client.query(
      `INSERT INTO "AuthSession" ("id", "tokenHash", "userId", "activeOrganizationId", "expiresAt")
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + INTERVAL '1 day')`,
      [ids.sessionId, tokenHash, ids.userId, ids.organizationId],
    );
    await client.query(
      `INSERT INTO "Order" (
         "id", "number", "paymentStatus", "processingStatus", "currency", "processedCount",
         "totalCount", "totalKopecks", "processingNote", "organizationId", "updatedAt"
       ) VALUES ($1, $2, 'UNPAID', 'RECEIVED', 'RUB', 0, 1, 0, 'receipt API integration', $3, CURRENT_TIMESTAMP)`,
      [ids.orderId, `RCV-API-${randomUUID()}`, ids.organizationId],
    );
    await client.query(
      `INSERT INTO "OrderItem" ("id", "orderId", "position", "clientName", "quantity", "unit", "status")
       VALUES ($1, $2, 1, 'Receipt API test product', 10, 'шт', 'MATCHED')`,
      [ids.sourceItemId, ids.orderId],
    );
    await client.query(
      `INSERT INTO "ProcurementRequest" ("id", "organizationId", "orderId", "cycleNumber", "status", "updatedAt")
       VALUES ($1, $2, $3, 1, 'DRAFT', CURRENT_TIMESTAMP)`,
      [ids.requestId, ids.organizationId, ids.orderId],
    );
    await client.query(
      `INSERT INTO "ProcurementRequestItem" (
         "id", "organizationId", "procurementRequestId", "requestOrderId", "sourceOrderId",
         "sourceOrderItemId", "position", "clientName", "requestedQuantity", "unit"
       ) VALUES ($1, $2, $3, $4, $4, $5, 1, 'Receipt API test product', 10, 'шт')`,
      [ids.requestItemId, ids.organizationId, ids.requestId, ids.orderId, ids.sourceItemId],
    );
    await client.query(
      `INSERT INTO "Supplier" ("id", "organizationId", "name", "updatedAt")
       VALUES ($1, $2, 'Receipt API supplier', CURRENT_TIMESTAMP)`,
      [ids.supplierId, ids.organizationId],
    );
    await client.query(
      `INSERT INTO "SupplierOffer" (
         "id", "organizationId", "procurementRequestItemId", "requestItemOrganizationId",
         "supplierId", "supplierOrganizationId", "status", "updatedAt"
       ) VALUES ($1, $2, $3, $2, $4, $2, 'ACTIVE', CURRENT_TIMESTAMP)`,
      [ids.offerId, ids.organizationId, ids.requestItemId, ids.supplierId],
    );
    await client.query(
      `INSERT INTO "OfferRevision" (
         "id", "organizationId", "supplierOfferId", "supplierOfferOrganizationId",
         "revisionNumber", "productName", "supplierSku", "unitPriceKopecks",
         "availableQuantity", "minOrderQuantity", "shippingEta", "validityDays",
         "compatibility", "recommendation"
       ) VALUES ($1, $2, $3, $2, 1, 'Receipt API supplier product', 'RCV-API-SKU', 1250,
                100, 1, '2 рабочих дня', NULL, 'CONFIRMED', NULL)`,
      [ids.revisionId, ids.organizationId, ids.offerId],
    );
    await client.query(
      `INSERT INTO "ProcurementAllocation" (
         "id", "organizationId", "procurementRequestItemId", "supplierOfferId",
         "supplierOfferItemId", "supplierOfferOrganizationId", "offerRevisionId",
         "revisionSupplierOfferId", "revisionOrganizationId", "quantity", "updatedAt"
       ) VALUES ($1, $2, $3, $4, $3, $2, $5, $4, $2, 10, CURRENT_TIMESTAMP)`,
      [ids.allocationId, ids.organizationId, ids.requestItemId, ids.offerId, ids.revisionId],
    );

    const generated = await client.query(
      `SELECT * FROM "generate_supplier_purchase_orders"($1, $2)`,
      [ids.organizationId, ids.requestId],
    );
    if (generated.rows.length !== 1) throw new Error("Expected one supplier purchase order");
    ids.purchaseOrderId = generated.rows[0].purchaseOrderId as string;
    const purchaseOrderItem = await client.query(
      `SELECT "id" FROM "SupplierPurchaseOrderItem" WHERE "organizationId" = $1 AND "supplierPurchaseOrderId" = $2`,
      [ids.organizationId, ids.purchaseOrderId],
    );
    if (purchaseOrderItem.rows.length !== 1) throw new Error("Expected one supplier purchase-order item");
    ids.purchaseOrderItemId = purchaseOrderItem.rows[0].id as string;

    await client.query(
      `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'ISSUED', $3, $4, $5)`,
      [ids.organizationId, ids.purchaseOrderId, ids.userId, "Sent to supplier", randomUUID()],
    );
    await client.query(
      `SELECT * FROM "transition_supplier_purchase_order"($1, $2, 'ACKNOWLEDGED', $3, $4, $5)`,
      [ids.organizationId, ids.purchaseOrderId, ids.userId, "Supplier confirmed", randomUUID()],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function cleanupFixtures(): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Security audit is append-only at runtime. Disable its immutable trigger
    // only inside this isolated local-test cleanup transaction.
    await client.query('ALTER TABLE "SecurityAuditEvent" DISABLE TRIGGER "SecurityAuditEvent_immutable"');
    await client.query('ALTER TABLE "SupplierPurchaseOrderItem" DISABLE TRIGGER "SupplierPurchaseOrderItem_immutable"');
    await client.query('ALTER TABLE "SupplierPurchaseOrder" DISABLE TRIGGER "SupplierPurchaseOrder_delete_guard"');
    await client.query('ALTER TABLE "SupplierPurchaseOrderEvent" DISABLE TRIGGER "SupplierPurchaseOrderEvent_immutable"');
    await client.query('ALTER TABLE "OfferRevision" DISABLE TRIGGER "OfferRevision_immutable"');
    await client.query('ALTER TABLE "SupplierReceipt" DISABLE TRIGGER "SupplierReceipt_delete_guard"');
    await client.query('ALTER TABLE "SupplierReceiptItem" DISABLE TRIGGER "SupplierReceiptItem_mutation_guard"');
    await client.query('ALTER TABLE "SupplierDiscrepancy" DISABLE TRIGGER "SupplierDiscrepancy_mutation_guard"');

    await client.query(`DELETE FROM "SecurityAuditEvent" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "SupplierPurchaseOrderEvent" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "SupplierDiscrepancy" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "SupplierReceiptItem" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "SupplierReceipt" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "SupplierPurchaseOrderItem" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "SupplierPurchaseOrder" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "ProcurementAllocation" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "OfferRevision" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "SupplierOffer" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "ProcurementRequestItem" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "ProcurementRequest" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "Supplier" WHERE "organizationId" = $1`, [ids.organizationId]);
    await client.query(`DELETE FROM "OrderItem" WHERE "orderId" = $1`, [ids.orderId]);
    await client.query(`DELETE FROM "Order" WHERE "id" = $1 AND "organizationId" = $2`, [ids.orderId, ids.organizationId]);
    await client.query(`DELETE FROM "AuthSession" WHERE "id" = $1`, [ids.sessionId]);
    await client.query(`DELETE FROM "OrganizationMembership" WHERE "id" = $1`, [ids.membershipId]);
    await client.query(`DELETE FROM "User" WHERE "id" = $1`, [ids.userId]);
    await client.query(`DELETE FROM "Organization" WHERE "id" = $1`, [ids.organizationId]);

    await client.query('ALTER TABLE "SupplierDiscrepancy" ENABLE TRIGGER "SupplierDiscrepancy_mutation_guard"');
    await client.query('ALTER TABLE "SupplierReceiptItem" ENABLE TRIGGER "SupplierReceiptItem_mutation_guard"');
    await client.query('ALTER TABLE "SupplierReceipt" ENABLE TRIGGER "SupplierReceipt_delete_guard"');
    await client.query('ALTER TABLE "OfferRevision" ENABLE TRIGGER "OfferRevision_immutable"');
    await client.query('ALTER TABLE "SupplierPurchaseOrderEvent" ENABLE TRIGGER "SupplierPurchaseOrderEvent_immutable"');
    await client.query('ALTER TABLE "SupplierPurchaseOrder" ENABLE TRIGGER "SupplierPurchaseOrder_delete_guard"');
    await client.query('ALTER TABLE "SupplierPurchaseOrderItem" ENABLE TRIGGER "SupplierPurchaseOrderItem_immutable"');
    await client.query('ALTER TABLE "SecurityAuditEvent" ENABLE TRIGGER "SecurityAuditEvent_immutable"');
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const databaseDescribe = describe.skipIf(!pool);

databaseDescribe("PostgreSQL procurement receipt API lifecycle", () => {
  beforeAll(async () => {
    createReceipt = (await import("../../app/api/procurement/purchase-orders/[purchaseOrderId]/receipts/route")).POST;
    listReceipts = (await import("../../app/api/procurement/purchase-orders/[purchaseOrderId]/receipts/route")).GET;
    createDiscrepancy = (await import("../../app/api/procurement/receipts/[receiptId]/discrepancies/route")).POST;
    const discrepancyRoute = await import("../../app/api/procurement/discrepancies/[discrepancyId]/route");
    removeDiscrepancy = discrepancyRoute.DELETE;
    resolveDiscrepancy = discrepancyRoute.PATCH;
    postReceipt = (await import("../../app/api/procurement/receipts/[receiptId]/post/route")).POST;
    voidReceipt = (await import("../../app/api/procurement/receipts/[receiptId]/void/route")).POST;
    const receiptItemRoute = await import("../../app/api/procurement/receipts/[receiptId]/items/[receiptItemId]/route");
    updateReceiptItem = receiptItemRoute.PATCH;
    removeReceiptItem = receiptItemRoute.DELETE;
    addReceiptItem = (await import("../../app/api/procurement/receipts/[receiptId]/items/route")).POST;
    listEvents = (await import("../../app/api/procurement/purchase-orders/[purchaseOrderId]/events/route")).GET;
    await createFixtures();
  });

  afterAll(async () => {
    try {
      await cleanupFixtures();
    } finally {
      await pool?.end();
    }
  });

  it("snapshots remaining quantities, serializes draft reservations, supports void/reconciliation and keeps create idempotent", async () => {
    const createVoidedDraft = await createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey: "receipt-api-void-draft",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 1,
          acceptedQuantity: 1,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const voidedDraftBody = await createVoidedDraft.json() as { receipt: { receiptId: string } };
    expect(createVoidedDraft.status).toBe(201);
    const voided = await voidReceipt(
      apiRequest(`/api/procurement/receipts/${voidedDraftBody.receipt.receiptId}/void`, "POST", { reason: "Test draft was entered in error" }),
      { params: Promise.resolve({ receiptId: voidedDraftBody.receipt.receiptId }) },
    );
    expect(voided.status).toBe(200);
    expect(await voided.json()).toMatchObject({ receipt: { receiptStatus: "VOIDED" } });

    const createFirstRequest = (idempotencyKey: string) => createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey,
        supplierDocumentNumber: "INV-1",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 4,
          acceptedQuantity: 4,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const concurrentCreates = await Promise.all([
      createFirstRequest("receipt-api-part-1"),
      createFirstRequest("receipt-api-part-1"),
    ]);
    const concurrentResults = await Promise.all(concurrentCreates.map(async (response) => ({
      status: response.status,
      body: await response.json() as { receipt?: { receiptId: string; created: boolean }; code?: string },
    })));
    expect(concurrentResults.map((result) => result.status).sort()).toEqual([200, 201]);
    const firstBody = concurrentResults.find((result) => result.status === 201)?.body as {
      receipt: { receiptId: string; created: boolean };
    };
    const replayBody = concurrentResults.find((result) => result.status === 200)?.body as {
      receipt: { receiptId: string; created: boolean };
    };
    expect(firstBody.receipt.created).toBe(true);
    expect(replayBody.receipt).toMatchObject({ receiptId: firstBody.receipt.receiptId, created: false });
    const overlappingDraft = await createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey: "receipt-api-overlapping-draft",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 2,
          acceptedQuantity: 2,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    expect(overlappingDraft.status).toBe(409);
    expect(await overlappingDraft.json()).toMatchObject({ code: "RECEIPT_LINE_RESERVED_BY_DRAFT" });

    const firstList = await listReceipts(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const firstReceipts = (await firstList.json() as { receipts: Array<{ id: string; items: Array<{ id: string; expectedQuantity: number; receivedQuantity: number }> }> }).receipts;
    const firstReceipt = firstReceipts.find((receipt) => receipt.id === firstBody.receipt.receiptId)!;
    expect(firstReceipt.items[0]).toMatchObject({ expectedQuantity: 10, receivedQuantity: 4 });

    const removedInitialLine = await removeReceiptItem(
      apiRequest(`/api/procurement/receipts/${firstReceipt.id}/items/${firstReceipt.items[0].id}`, "DELETE"),
      { params: Promise.resolve({ receiptId: firstReceipt.id, receiptItemId: firstReceipt.items[0].id }) },
    );
    expect(removedInitialLine.status).toBe(200);

    const addedLine = await addReceiptItem(
      apiRequest(`/api/procurement/receipts/${firstReceipt.id}/items`, "POST", {
        supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
        receivedQuantity: 4,
        acceptedQuantity: 4,
        rejectedQuantity: 0,
        conditionNote: "Line added after the draft was created",
      }),
      { params: Promise.resolve({ receiptId: firstReceipt.id }) },
    );
    expect(addedLine.status).toBe(201);

    const firstListAfterAdd = await listReceipts(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const receiptsAfterAdd = (await firstListAfterAdd.json() as { receipts: Array<{ id: string; items: Array<{ id: string; expectedQuantity: number; receivedQuantity: number }> }> }).receipts;
    const firstReceiptAfterAdd = receiptsAfterAdd.find((receipt) => receipt.id === firstReceipt.id)!;
    expect(firstReceiptAfterAdd.items[0]).toMatchObject({ expectedQuantity: 10, receivedQuantity: 4 });

    const updatedLine = await updateReceiptItem(
      apiRequest(`/api/procurement/receipts/${firstReceipt.id}/items/${firstReceiptAfterAdd.items[0].id}`, "PATCH", {
        receivedQuantity: 4, acceptedQuantity: 4, rejectedQuantity: 0, conditionNote: "Package condition checked",
      }),
      { params: Promise.resolve({ receiptId: firstReceipt.id, receiptItemId: firstReceiptAfterAdd.items[0].id }) },
    );
    expect(updatedLine.status).toBe(200);

    const removableDiscrepancy = await createDiscrepancy(
      apiRequest(`/api/procurement/receipts/${firstReceipt.id}/discrepancies`, "POST", {
        supplierReceiptItemId: firstReceiptAfterAdd.items[0].id,
        kind: "OTHER",
        quantity: 1,
        description: "Temporary test discrepancy",
      }),
      { params: Promise.resolve({ receiptId: firstReceipt.id }) },
    );
    expect(removableDiscrepancy.status).toBe(201);
    const removableBody = await removableDiscrepancy.json() as { discrepancy: { id: string } };
    const removed = await removeDiscrepancy(
      apiRequest(`/api/procurement/discrepancies/${removableBody.discrepancy.id}`, "DELETE"),
      { params: Promise.resolve({ discrepancyId: removableBody.discrepancy.id }) },
    );
    expect(removed.status).toBe(200);

    const shortageOne = await createDiscrepancy(
      apiRequest(`/api/procurement/receipts/${firstReceipt.id}/discrepancies`, "POST", {
        supplierReceiptItemId: firstReceiptAfterAdd.items[0].id,
        kind: "SHORTAGE",
        quantity: 6,
        description: "Six units were not delivered in the first shipment.",
      }),
      { params: Promise.resolve({ receiptId: firstReceipt.id }) },
    );
    expect(shortageOne.status).toBe(201);
    const shortageOneBody = await shortageOne.json() as { discrepancy: { id: string } };
    const shortageOneId = shortageOneBody.discrepancy.id;
    const prematureResolution = await resolveDiscrepancy(
      apiRequest(`/api/procurement/discrepancies/${shortageOneId}`, "PATCH", {
        status: "RESOLVED", resolutionNote: "This must not be allowed before posting.",
      }),
      { params: Promise.resolve({ discrepancyId: shortageOneId }) },
    );
    expect(prematureResolution.status).toBe(409);
    expect(await prematureResolution.json()).toMatchObject({ code: "RECEIPT_NOT_POSTED" });

    const postFirst = await postReceipt(
      apiRequest(`/api/procurement/receipts/${firstReceipt.id}/post`, "POST", { reason: "First partial delivery" }),
      { params: Promise.resolve({ receiptId: firstReceipt.id }) },
    );
    expect(postFirst.status).toBe(200);
    expect(await postFirst.json()).toMatchObject({ receipt: { receiptStatus: "POSTED", purchaseOrderStatus: "PARTIALLY_FULFILLED" } });

    const replay = await createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey: "receipt-api-part-1",
        supplierDocumentNumber: "INV-1",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 4,
          acceptedQuantity: 4,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const idempotentReplayBody = await replay.json() as { receipt: { receiptId: string; created: boolean } };
    expect(replay.status).toBe(200);
    expect(idempotentReplayBody.receipt).toMatchObject({ receiptId: firstReceipt.id, created: false });

    const overReceipt = await createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey: "receipt-api-over-attempt",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 7,
          acceptedQuantity: 7,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    expect(overReceipt.status).toBe(400);
    expect(await overReceipt.json()).toMatchObject({ code: "RECEIVED_QUANTITY_EXCEEDS_EXPECTED" });

    const createSecond = await createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey: "receipt-api-part-2",
        supplierDocumentNumber: "INV-2",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 3,
          acceptedQuantity: 3,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const secondBody = await createSecond.json() as { receipt: { receiptId: string; created: boolean } };
    expect(createSecond.status).toBe(201);
    const secondList = await listReceipts(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const allAfterSecond = (await secondList.json() as { receipts: Array<{ id: string; items: Array<{ id: string; expectedQuantity: number; receivedQuantity: number }> }> }).receipts;
    const secondReceipt = allAfterSecond.find((receipt) => receipt.id === secondBody.receipt.receiptId)!;
    expect(secondReceipt.items[0]).toMatchObject({ expectedQuantity: 6, receivedQuantity: 3 });

    const shortageTwo = await createDiscrepancy(
      apiRequest(`/api/procurement/receipts/${secondReceipt.id}/discrepancies`, "POST", {
        supplierReceiptItemId: secondReceipt.items[0].id,
        kind: "SHORTAGE",
        quantity: 3,
        description: "Three units were not delivered in the second shipment.",
      }),
      { params: Promise.resolve({ receiptId: secondReceipt.id }) },
    );
    expect(shortageTwo.status).toBe(201);
    const postSecond = await postReceipt(
      apiRequest(`/api/procurement/receipts/${secondReceipt.id}/post`, "POST", { reason: "Second partial delivery" }),
      { params: Promise.resolve({ receiptId: secondReceipt.id }) },
    );
    expect(postSecond.status).toBe(200);
    expect(await postSecond.json()).toMatchObject({ receipt: { receiptStatus: "POSTED", purchaseOrderStatus: "PARTIALLY_FULFILLED" } });

    const createThird = await createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey: "receipt-api-part-3",
        supplierDocumentNumber: "INV-3",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 3,
          acceptedQuantity: 3,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const thirdBody = await createThird.json() as { receipt: { receiptId: string } };
    expect(createThird.status).toBe(201);
    const thirdList = await listReceipts(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const allAfterThird = (await thirdList.json() as { receipts: Array<{ id: string; items: Array<{ expectedQuantity: number }> }> }).receipts;
    const thirdReceipt = allAfterThird.find((receipt) => receipt.id === thirdBody.receipt.receiptId)!;
    expect(thirdReceipt.items[0]?.expectedQuantity).toBe(3);

    const postThird = await postReceipt(
      apiRequest(`/api/procurement/receipts/${thirdReceipt.id}/post`, "POST", { reason: "Final delivery" }),
      { params: Promise.resolve({ receiptId: thirdReceipt.id }) },
    );
    expect(postThird.status).toBe(200);
    expect(await postThird.json()).toMatchObject({ receipt: { receiptStatus: "POSTED", purchaseOrderStatus: "FULFILLED" } });

    const deletePostedDiscrepancy = await removeDiscrepancy(
      apiRequest(`/api/procurement/discrepancies/${shortageOneId}`, "DELETE"),
      { params: Promise.resolve({ discrepancyId: shortageOneId }) },
    );
    expect(deletePostedDiscrepancy.status).toBe(409);

    const resolved = await resolveDiscrepancy(
      apiRequest(`/api/procurement/discrepancies/${shortageOneId}`, "PATCH", {
        status: "RESOLVED",
        resolutionNote: "Supplier confirmed the backorder was cancelled.",
      }),
      { params: Promise.resolve({ discrepancyId: shortageOneId }) },
    );
    expect(resolved.status).toBe(200);

    const eventsResponse = await listEvents(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/events?limit=100`),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    const eventBody = await eventsResponse.json() as { events: Array<{ eventType: string; actorReference: string | null }> };
    expect(eventsResponse.status).toBe(200);
    expect(eventBody.events.some((event) => event.eventType === "RECEIPT_VOIDED" && event.actorReference === ids.userId)).toBe(true);
    expect(eventBody.events.some((event) => event.eventType === "RECEIPT_POSTED" && event.actorReference === ids.userId)).toBe(true);
    expect(eventBody.events.some((event) => event.eventType === "DISCREPANCY_RECORDED" && event.actorReference === ids.userId)).toBe(true);
    expect(eventBody.events.some((event) => event.eventType === "DISCREPANCY_RESOLVED" && event.actorReference === ids.userId)).toBe(true);

    const afterFulfilled = await createReceipt(
      apiRequest(`/api/procurement/purchase-orders/${ids.purchaseOrderId}/receipts`, "POST", {
        idempotencyKey: "receipt-api-after-fulfilled",
        items: [{
          supplierPurchaseOrderItemId: ids.purchaseOrderItemId,
          receivedQuantity: 1,
          acceptedQuantity: 1,
          rejectedQuantity: 0,
        }],
      }),
      { params: Promise.resolve({ purchaseOrderId: ids.purchaseOrderId }) },
    );
    expect(afterFulfilled.status).toBe(409);
    expect(await afterFulfilled.json()).toMatchObject({ code: "PURCHASE_ORDER_NOT_RECEIVABLE" });
  });
});
