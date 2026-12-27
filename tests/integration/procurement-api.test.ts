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

// These tests use the actual Route Handlers and session resolver, but are
// deliberately restricted to the isolated local/CI PostgreSQL database.
const pool = isLocalDatabase && databaseUrl ? new Pool({ connectionString: databaseUrl, max: 2 }) : null;

const ids = {
  organizationA: randomUUID(),
  organizationB: randomUUID(),
  userA: randomUUID(),
  membershipA: randomUUID(),
  sessionA: randomUUID(),
  supplierA: randomUUID(),
  supplierB: randomUUID(),
  token: randomBytes(32).toString("base64url"),
};
const tokenHash = createHash("sha256").update(ids.token, "utf8").digest("hex");
const cookieName = process.env.NODE_ENV === "production"
  ? "__Host-buyer_cabinet_session"
  : "buyer_cabinet_session";
const sessionCookie = `${cookieName}=${ids.token}`;

let listSuppliers: typeof import("../../app/api/procurement/suppliers/route").GET;
let readSupplier: typeof import("../../app/api/procurement/suppliers/[supplierId]/route").GET;
let createSupplier: typeof import("../../app/api/procurement/suppliers/route").POST;
let createOffer: typeof import("../../app/api/procurement/offers/route").POST;

async function createFixtures(): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
       VALUES ($1, 'Procurement API tenant A', false, CURRENT_TIMESTAMP),
              ($2, 'Procurement API tenant B', false, CURRENT_TIMESTAMP)`,
      [ids.organizationA, ids.organizationB],
    );
    await client.query(
      `INSERT INTO "User" ("id", "email", "name", "passwordHash", "status", "updatedAt")
       VALUES ($1, $2, 'Procurement API BUYER', 'scrypt$integration-placeholder', 'ACTIVE', CURRENT_TIMESTAMP)`,
      [ids.userA, `procurement-api-${randomUUID()}@example.test`],
    );
    await client.query(
      `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "status", "updatedAt")
       VALUES ($1, $2, $3, 'BUYER', 'ACTIVE', CURRENT_TIMESTAMP)`,
      [ids.membershipA, ids.organizationA, ids.userA],
    );
    await client.query(
      `INSERT INTO "AuthSession" ("id", "tokenHash", "userId", "activeOrganizationId", "expiresAt")
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + INTERVAL '7 days')`,
      [ids.sessionA, tokenHash, ids.userA, ids.organizationA],
    );
    await client.query(
      `INSERT INTO "Supplier" ("id", "organizationId", "name", "updatedAt")
       VALUES ($1, $2, 'Tenant A supplier', CURRENT_TIMESTAMP),
              ($3, $4, 'Tenant B secret supplier', CURRENT_TIMESTAMP)`,
      [ids.supplierA, ids.organizationA, ids.supplierB, ids.organizationB],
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
    await client.query(`DELETE FROM "Supplier" WHERE "id" = ANY($1::text[])`, [[ids.supplierA, ids.supplierB]]);
    await client.query(`DELETE FROM "AuthSession" WHERE "id" = $1`, [ids.sessionA]);
    await client.query(`DELETE FROM "OrganizationMembership" WHERE "id" = $1`, [ids.membershipA]);
    await client.query(`DELETE FROM "User" WHERE "id" = $1`, [ids.userA]);
    await client.query(`DELETE FROM "Organization" WHERE "id" = ANY($1::text[])`, [[ids.organizationA, ids.organizationB]]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

describe.skipIf(!pool)("PostgreSQL procurement API authorization boundary", () => {
  beforeAll(async () => {
    const suppliersRoute = await import("../../app/api/procurement/suppliers/route");
    const supplierRoute = await import("../../app/api/procurement/suppliers/[supplierId]/route");
    listSuppliers = suppliersRoute.GET;
    createSupplier = suppliersRoute.POST;
    readSupplier = supplierRoute.GET;
    createOffer = (await import("../../app/api/procurement/offers/route")).POST;
    await createFixtures();
  });

  afterAll(async () => {
    try {
      await removeFixtures();
    } finally {
      await pool?.end();
    }
  });

  it("uses only the active session tenant even when the query requests another organization", async () => {
    const response = await listSuppliers(new Request(
      `http://localhost:3000/api/procurement/suppliers?organizationId=${ids.organizationB}`,
      { headers: { cookie: sessionCookie } },
    ));
    const body = await response.json() as { suppliers: Array<{ id: string; name: string }> };

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.suppliers.map((supplier) => supplier.id)).toEqual([ids.supplierA]);
    expect(body.suppliers.some((supplier) => supplier.name === "Tenant B secret supplier")).toBe(false);
  });

  it("returns not found for a resource id owned by a different tenant", async () => {
    const response = await readSupplier(
      new Request("http://localhost:3000/api/procurement/suppliers/foreign", {
        headers: { cookie: sessionCookie },
      }),
      { params: Promise.resolve({ supplierId: ids.supplierB }) },
    );

    expect(response.status).toBe(404);
  });

  it("allows a BUYER to read procurement but denies supplier management before any write", async () => {
    const response = await createSupplier(new Request("http://localhost:3000/api/procurement/suppliers", {
      method: "POST",
      headers: {
        cookie: sessionCookie,
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Must not be created" }),
    }));

    expect(response.status).toBe(403);
    const count = await pool!.query(
      `SELECT COUNT(*)::integer AS count FROM "Supplier" WHERE "organizationId" = $1`,
      [ids.organizationA],
    );
    expect(count.rows[0].count).toBe(1);
  });

  it("denies a BUYER offer-management request before parsing or writing its body", async () => {
    const response = await createOffer(new Request("http://localhost:3000/api/procurement/offers", {
      method: "POST",
      headers: {
        cookie: sessionCookie,
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects an unauthenticated procurement read", async () => {
    const response = await listSuppliers(new Request("http://localhost:3000/api/procurement/suppliers"));
    expect(response.status).toBe(401);
  });

  it("rejects a session revoked after it was issued", async () => {
    await pool!.query(
      `UPDATE "AuthSession" SET "revokedAt" = CURRENT_TIMESTAMP WHERE "id" = $1`,
      [ids.sessionA],
    );

    const response = await listSuppliers(new Request("http://localhost:3000/api/procurement/suppliers", {
      headers: { cookie: sessionCookie },
    }));
    expect(response.status).toBe(401);
  });
});
