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

const pool = isLocalDatabase && databaseUrl ? new Pool({ connectionString: databaseUrl, max: 2 }) : null;
const ids = {
  organizationA: randomUUID(),
  organizationB: randomUUID(),
  managerUser: randomUUID(),
  viewerUser: randomUUID(),
  managerMembership: randomUUID(),
  viewerMembership: randomUUID(),
  managerSession: randomUUID(),
  viewerSession: randomUUID(),
  orderA: randomUUID(),
  orderB: randomUUID(),
  itemA1: randomUUID(),
  itemA2: randomUUID(),
  itemB1: randomUUID(),
  closedCycle: randomUUID(),
};
const managerToken = randomBytes(32).toString("base64url");
const viewerToken = randomBytes(32).toString("base64url");
const hash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
const cookieName = process.env.NODE_ENV === "production"
  ? "__Host-buyer_cabinet_session"
  : "buyer_cabinet_session";
const managerCookie = `${cookieName}=${managerToken}`;
const viewerCookie = `${cookieName}=${viewerToken}`;

let listOrders: typeof import("../../app/api/procurement/orders/route").GET;
let listRequests: typeof import("../../app/api/procurement/requests/route").GET;
let createRequest: typeof import("../../app/api/procurement/requests/route").POST;

async function createFixtures(): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
       VALUES ($1, 'Cycle tenant A', false, CURRENT_TIMESTAMP),
              ($2, 'Cycle tenant B', false, CURRENT_TIMESTAMP)`,
      [ids.organizationA, ids.organizationB],
    );
    await client.query(
      `INSERT INTO "User" ("id", "email", "name", "passwordHash", "status", "updatedAt")
       VALUES ($1, $2, 'Procurement manager', 'scrypt$integration-placeholder', 'ACTIVE', CURRENT_TIMESTAMP),
              ($3, $4, 'Procurement viewer', 'scrypt$integration-placeholder', 'ACTIVE', CURRENT_TIMESTAMP)`,
      [ids.managerUser, `cycle-manager-${randomUUID()}@example.test`, ids.viewerUser, `cycle-viewer-${randomUUID()}@example.test`],
    );
    await client.query(
      `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "status", "updatedAt")
       VALUES ($1, $2, $3, 'PROCUREMENT_MANAGER', 'ACTIVE', CURRENT_TIMESTAMP),
              ($4, $2, $5, 'VIEWER', 'ACTIVE', CURRENT_TIMESTAMP)`,
      [ids.managerMembership, ids.organizationA, ids.managerUser, ids.viewerMembership, ids.viewerUser],
    );
    await client.query(
      `INSERT INTO "AuthSession" ("id", "tokenHash", "userId", "activeOrganizationId", "expiresAt")
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + INTERVAL '7 days'),
              ($5, $6, $7, $4, CURRENT_TIMESTAMP + INTERVAL '7 days')`,
      [ids.managerSession, hash(managerToken), ids.managerUser, ids.organizationA, ids.viewerSession, hash(viewerToken), ids.viewerUser],
    );
    await client.query(
      `INSERT INTO "Order" (
         "id", "number", "paymentStatus", "processingStatus", "currency",
         "processedCount", "totalCount", "totalKopecks", "processingNote",
         "organizationId", "createdAt", "updatedAt"
       ) VALUES
         ($1, $3, 'UNPAID', 'RECEIVED', 'RUB', 0, 2, 0, 'cycle test', $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
         ($2, $4, 'UNPAID', 'RECEIVED', 'RUB', 0, 1, 0, 'foreign cycle test', $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [ids.orderA, ids.orderB, `CYCLE-A-${randomUUID()}`, `CYCLE-B-${randomUUID()}`, ids.organizationA, ids.organizationB],
    );
    await client.query(
      `INSERT INTO "OrderItem" ("id", "orderId", "position", "clientName", "quantity", "unit", "status")
       VALUES ($1, $4, 1, 'PVC pipe DN110', 12, 'шт.', 'PENDING'),
              ($2, $4, 2, 'PVC elbow DN110', 4, 'шт.', 'PENDING'),
              ($3, $5, 1, 'Foreign tenant item', 8, 'шт.', 'PENDING')`,
      [ids.itemA1, ids.itemA2, ids.itemB1, ids.orderA, ids.orderB],
    );
    await client.query(
      `INSERT INTO "ProcurementRequest" ("id", "organizationId", "orderId", "cycleNumber", "status", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, 1, 'CANCELLED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [ids.closedCycle, ids.organizationA, ids.orderA],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function removeFixtures(): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // The audit journal is append-only in runtime. Disable its immutable
    // trigger only inside this isolated local-test cleanup transaction.
    await client.query('ALTER TABLE "SecurityAuditEvent" DISABLE TRIGGER "SecurityAuditEvent_immutable"');
    await client.query(
      `DELETE FROM "SecurityAuditEvent"
       WHERE "organizationId" = $1 AND "actorUserId" = $2 AND "eventType" = 'PROCUREMENT_REQUEST_CREATED'`,
      [ids.organizationA, ids.managerUser],
    );
    await client.query(`DELETE FROM "ProcurementRequest" WHERE "organizationId" = $1 AND "orderId" = ANY($2::text[])`, [ids.organizationA, [ids.orderA]]);
    await client.query(`DELETE FROM "OrderItem" WHERE "orderId" = ANY($1::text[])`, [[ids.orderA, ids.orderB]]);
    await client.query(`DELETE FROM "Order" WHERE "id" = ANY($1::text[])`, [[ids.orderA, ids.orderB]]);
    await client.query(`DELETE FROM "AuthSession" WHERE "id" = ANY($1::text[])`, [[ids.managerSession, ids.viewerSession]]);
    await client.query(`DELETE FROM "OrganizationMembership" WHERE "id" = ANY($1::text[])`, [[ids.managerMembership, ids.viewerMembership]]);
    await client.query(`DELETE FROM "User" WHERE "id" = ANY($1::text[])`, [[ids.managerUser, ids.viewerUser]]);
    await client.query(`DELETE FROM "Organization" WHERE "id" = ANY($1::text[])`, [[ids.organizationA, ids.organizationB]]);
    await client.query('ALTER TABLE "SecurityAuditEvent" ENABLE TRIGGER "SecurityAuditEvent_immutable"');
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function managerRequest(url: string, body?: Record<string, unknown>) {
  return new Request(url, {
    method: body ? "POST" : "GET",
    headers: body ? {
      cookie: managerCookie,
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    } : { cookie: managerCookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe.skipIf(!pool)("PostgreSQL procurement source order and cycle API", () => {
  beforeAll(async () => {
    listOrders = (await import("../../app/api/procurement/orders/route")).GET;
    const requestsRoute = await import("../../app/api/procurement/requests/route");
    listRequests = requestsRoute.GET;
    createRequest = requestsRoute.POST;
    await createFixtures();
  });

  afterAll(async () => {
    try {
      await removeFixtures();
    } finally {
      await pool?.end();
    }
  });

  it("lists only source orders belonging to the active tenant", async () => {
    const response = await listOrders(managerRequest("http://localhost:3000/api/procurement/orders?organizationId=foreign"));
    const body = await response.json() as { orders: Array<{ id: string; itemCount: number }> };
    expect(response.status).toBe(200);
    expect(body.orders).toHaveLength(1);
    expect(body.orders[0]).toMatchObject({
      id: ids.orderA,
      itemCount: 2,
      latestCycle: { id: ids.closedCycle, cycleNumber: 1, status: "CANCELLED" },
    });
  });

  it("requires explicit confirmation before repeating a previously closed cycle", async () => {
    const response = await createRequest(
      managerRequest("http://localhost:3000/api/procurement/requests", { orderId: ids.orderA }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "PROCUREMENT_CYCLE_REPEAT_CONFIRMATION_REQUIRED" });
  });

  it("creates a new cycle from database-owned order item snapshots and increments the cycle number", async () => {
    const response = await createRequest(
      managerRequest("http://localhost:3000/api/procurement/requests", { orderId: ids.orderA, confirmRepeat: true }),
    );
    const body = await response.json() as { procurementRequest: { id: string; cycleNumber: number; itemCount: number; status: string } };
    expect(response.status).toBe(201);
    expect(body.procurementRequest).toMatchObject({ cycleNumber: 2, itemCount: 2, status: "DRAFT" });

    const snapshots = await pool!.query(
      `SELECT "position", "clientName", "requestedQuantity", "unit"
         FROM "ProcurementRequestItem"
        WHERE "procurementRequestId" = $1
        ORDER BY "position"`,
      [body.procurementRequest.id],
    );
    expect(snapshots.rows).toEqual([
      { position: 1, clientName: "PVC pipe DN110", requestedQuantity: 12, unit: "шт." },
      { position: 2, clientName: "PVC elbow DN110", requestedQuantity: 4, unit: "шт." },
    ]);
    const audit = await pool!.query(
      `SELECT "actorUserId", "organizationId" FROM "SecurityAuditEvent"
        WHERE "eventType" = 'PROCUREMENT_REQUEST_CREATED'
          AND "metadata"->>'procurementRequestId' = $1`,
      [body.procurementRequest.id],
    );
    expect(audit.rows).toEqual([{ actorUserId: ids.managerUser, organizationId: ids.organizationA }]);
  });

  it("rejects a second open cycle for the same source order", async () => {
    const response = await createRequest(
      managerRequest("http://localhost:3000/api/procurement/requests", { orderId: ids.orderA, confirmRepeat: true }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "ACTIVE_PROCUREMENT_CYCLE_EXISTS" });
  });

  it("does not reveal an order belonging to a different tenant", async () => {
    const response = await createRequest(
      managerRequest("http://localhost:3000/api/procurement/requests", { orderId: ids.orderB }),
    );
    expect(response.status).toBe(404);
  });

  it("denies a read-only member from creating a procurement cycle", async () => {
    const response = await createRequest(new Request("http://localhost:3000/api/procurement/requests", {
      method: "POST",
      headers: {
        cookie: viewerCookie,
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ orderId: ids.orderA }),
    }));
    expect(response.status).toBe(403);
    const count = await pool!.query(
      `SELECT COUNT(*)::integer AS count FROM "ProcurementRequest" WHERE "organizationId" = $1 AND "orderId" = $2`,
      [ids.organizationA, ids.orderA],
    );
    expect(count.rows[0].count).toBe(2);
  });

  it("returns request cycles only from the active tenant", async () => {
    const response = await listRequests(managerRequest("http://localhost:3000/api/procurement/requests?organizationId=foreign"));
    const body = await response.json() as { requests: Array<{ orderId: string; cycleNumber: number }> };
    expect(response.status).toBe(200);
    expect(body.requests.every((entry) => entry.orderId === ids.orderA)).toBe(true);
    expect(body.requests.some((entry) => entry.cycleNumber === 2)).toBe(true);
  });
});
