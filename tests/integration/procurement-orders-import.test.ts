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
const pool = isLocalDatabase && databaseUrl ? new Pool({ connectionString: databaseUrl, max: 3 }) : null;

const organizationId = randomUUID();
const userId = randomUUID();
const membershipId = randomUUID();
const sessionId = randomUUID();
const token = randomBytes(32).toString("base64url");
const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
const cookieName = process.env.NODE_ENV === "production" ? "__Host-buyer_cabinet_session" : "buyer_cabinet_session";
const origin = "http://localhost:3000";
const cookie = `${cookieName}=${token}`;

const headers = [
  "externalOrderId", "orderNumber", "orderDate", "currency", "payerName", "payerInn", "payerKpp",
  "payerAddress", "payerEmail", "payerNote", "itemPosition", "itemName", "quantity",
  "unit", "unitPriceRub", "supplierName", "supplierSku", "shippingEta",
];

function importRows(externalId: string, orderNumber: string, quantity = "4") {
  const values: Record<string, string> = {
    externalOrderId: externalId,
    orderNumber,
    orderDate: "2026-12-10",
    currency: "RUB",
    payerName: "Import integration payer",
    payerInn: "1234567890",
    payerKpp: "123456789",
    payerAddress: "Import integration address",
    payerEmail: "integration@example.test",
    payerNote: "",
    itemPosition: "1",
    itemName: "Imported integration item",
    quantity,
    unit: "шт",
    unitPriceRub: "10.25",
    supplierName: "",
    supplierSku: "",
    shippingEta: "",
  };
  return [headers, headers.map((header) => values[header])];
}

let previewImport: typeof import("../../app/api/procurement/orders/import/preview/route").POST;
let commitImport: typeof import("../../app/api/procurement/orders/import/route").POST;

function makeRequest(path: string, body: unknown) {
  return new Request(`${origin}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
      origin,
    },
    body: JSON.stringify(body),
  });
}

async function callImport(handler: typeof commitImport, rows: unknown) {
  const response = await handler(makeRequest("/api/procurement/orders/import", { rows }));
  return { response, body: await response.json() as Record<string, unknown> };
}

async function cleanup() {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query('ALTER TABLE "SecurityAuditEvent" DISABLE TRIGGER "SecurityAuditEvent_immutable"');
    await client.query('DELETE FROM "SecurityAuditEvent" WHERE "organizationId" = $1 AND "eventType" = \'SOURCE_ORDERS_IMPORTED\'', [organizationId]);
    await client.query('ALTER TABLE "SecurityAuditEvent" ENABLE TRIGGER "SecurityAuditEvent_immutable"');
    await client.query('DELETE FROM "Order" WHERE "organizationId" = $1 AND "externalSource" = \'CSV_XLSX\'', [organizationId]);
    await client.query('DELETE FROM "AuthSession" WHERE "id" = $1', [sessionId]);
    await client.query('DELETE FROM "OrganizationMembership" WHERE "id" = $1', [membershipId]);
    await client.query('DELETE FROM "User" WHERE "id" = $1', [userId]);
    await client.query('DELETE FROM "Organization" WHERE "id" = $1', [organizationId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function createFixtures() {
  if (!pool) return;
  await pool.query(
    `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
     VALUES ($1, 'Order import integration', false, CURRENT_TIMESTAMP)`,
    [organizationId],
  );
  await pool.query(
    `INSERT INTO "User" ("id", "email", "name", "passwordHash", "status", "updatedAt")
     VALUES ($1, $2, 'Order import test', 'scrypt$import-test-only', 'ACTIVE', CURRENT_TIMESTAMP)`,
    [userId, `order-import-${userId}@example.test`],
  );
  await pool.query(
    `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "status", "updatedAt")
     VALUES ($1, $2, $3, 'OWNER', 'ACTIVE', CURRENT_TIMESTAMP)`,
    [membershipId, organizationId, userId],
  );
  await pool.query(
    `INSERT INTO "AuthSession" ("id", "tokenHash", "userId", "activeOrganizationId", "expiresAt")
     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + INTERVAL '1 hour')`,
    [sessionId, tokenHash, userId, organizationId],
  );
}

describe.skipIf(!pool)("CSV/XLSX upstream source order import API", () => {
  beforeAll(async () => {
    ({ POST: previewImport } = await import("../../app/api/procurement/orders/import/preview/route"));
    ({ POST: commitImport } = await import("../../app/api/procurement/orders/import/route"));
    await createFixtures();
  });

  afterAll(async () => {
    await cleanup();
    await pool?.end();
  });

  it("previews an organization-scoped grouped order without writing data", async () => {
    const rows = importRows(`EXT-${randomUUID()}`, `IMPORT-${randomUUID()}`);
    const response = await previewImport(makeRequest("/api/procurement/orders/import/preview", { rows }));
    const body = await response.json() as { preview: { orders: Array<{ status: string; itemCount: number }>; canImport: boolean } };

    expect(response.status).toBe(200);
    expect(body.preview.orders).toHaveLength(1);
    expect(body.preview.orders[0]).toMatchObject({ status: "NEW", itemCount: 1 });
    expect(body.preview.canImport).toBe(true);
    const count = await pool!.query('SELECT count(*)::int AS count FROM "Order" WHERE "organizationId" = $1', [organizationId]);
    expect(count.rows[0].count).toBe(0);
  });

  it("creates order, payer and item atomically, skips exact replays and rejects changed payloads", async () => {
    const externalId = `EXT-${randomUUID()}`;
    const orderNumber = `IMPORT-${randomUUID()}`;
    const rows = importRows(externalId, orderNumber);

    const first = await callImport(commitImport, rows);
    expect(first.response.status).toBe(201);
    expect(first.body).toMatchObject({ createdOrders: 1, createdItems: 1, skippedDuplicates: 0 });

    const stored = await pool!.query(
      `SELECT o."number", o."externalSource", o."externalId", o."externalIdentityKey", to_char(o."sourceOrderDate", 'YYYY-MM-DD') AS "sourceOrderDate", o."totalKopecks", p."name" AS "payerName",
              i."clientName", i."quantity", i."unitPriceKopecks", i."status"
         FROM "Order" o
         JOIN "Payer" p ON p."orderId" = o."id"
         JOIN "OrderItem" i ON i."orderId" = o."id"
        WHERE o."organizationId" = $1 AND o."externalId" = $2`,
      [organizationId, externalId],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]).toMatchObject({
      number: orderNumber,
      externalSource: "CSV_XLSX",
      externalId,
      externalIdentityKey: `${organizationId}:CSV_XLSX:${externalId}`,
      sourceOrderDate: "2026-12-10",
      totalKopecks: 4100,
      payerName: "Import integration payer",
      clientName: "Imported integration item",
      quantity: 4,
      unitPriceKopecks: 1025,
      status: "PENDING",
    });

    const replay = await callImport(commitImport, rows);
    expect(replay.response.status).toBe(200);
    expect(replay.body).toMatchObject({ createdOrders: 0, createdItems: 0, skippedDuplicates: 1 });

    const changed = await callImport(commitImport, importRows(externalId, orderNumber, "5"));
    expect(changed.response.status).toBe(409);
    expect(changed.body).toMatchObject({ code: "IMPORT_CONFLICT" });

    const unchanged = await pool!.query(
      'SELECT "totalCount", "totalKopecks" FROM "Order" WHERE "organizationId" = $1 AND "externalId" = $2',
      [organizationId, externalId],
    );
    expect(unchanged.rows[0]).toEqual({ totalCount: 1, totalKopecks: 4100 });
  });

  it("rejects a conflicting batch without partially importing its new orders", async () => {
    const existingExternalId = `EXT-${randomUUID()}`;
    const existingNumber = `IMPORT-${randomUUID()}`;
    const initialRows = importRows(existingExternalId, existingNumber);
    const initial = await callImport(commitImport, initialRows);
    expect(initial.response.status).toBe(201);

    const newExternalId = `EXT-${randomUUID()}`;
    const newOrderNumber = `IMPORT-${randomUUID()}`;
    const changedExistingRow = importRows(existingExternalId, existingNumber, "9")[1];
    const newOrderRow = importRows(newExternalId, newOrderNumber)[1];
    const batch = [headers, changedExistingRow, newOrderRow];
    const result = await callImport(commitImport, batch);

    expect(result.response.status).toBe(409);
    expect(result.body).toMatchObject({ code: "IMPORT_CONFLICT" });
    const notPartiallyCreated = await pool!.query(
      'SELECT count(*)::int AS count FROM "Order" WHERE "organizationId" = $1 AND "externalId" = $2',
      [organizationId, newExternalId],
    );
    expect(notPartiallyCreated.rows[0].count).toBe(0);
    const noCycle = await pool!.query(
      `SELECT count(*)::int AS count FROM "ProcurementRequest" request_record
        JOIN "Order" source_order ON source_order."id" = request_record."orderId"
       WHERE source_order."organizationId" = $1 AND source_order."externalId" = $2`,
      [organizationId, existingExternalId],
    );
    expect(noCycle.rows[0].count).toBe(0);
  });

  it("rejects tenant fields supplied by the file request and serializes concurrent duplicate imports", async () => {
    const malicious = await commitImport(makeRequest("/api/procurement/orders/import", {
      rows: importRows(`EXT-${randomUUID()}`, `IMPORT-${randomUUID()}`),
      organizationId: "99999999-9999-4999-8999-999999999999",
    }));
    expect(malicious.status).toBe(400);
    expect(await malicious.json()).toMatchObject({ code: "TENANT_CONTEXT_FORBIDDEN" });

    const rows = importRows(`EXT-${randomUUID()}`, `IMPORT-${randomUUID()}`);
    const results = await Promise.all([
      callImport(commitImport, rows),
      callImport(commitImport, rows),
    ]);
    expect(results.map((result) => result.response.status).sort()).toEqual([200, 201]);
    const bodies = results.map((result) => result.body);
    expect(bodies.reduce((sum, body) => sum + Number(body.createdOrders ?? 0), 0)).toBe(1);
    expect(bodies.reduce((sum, body) => sum + Number(body.skippedDuplicates ?? 0), 0)).toBe(1);
  });
});
