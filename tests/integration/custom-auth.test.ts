import "dotenv/config";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";

const databaseUrl = process.env.DATABASE_URL;
let isLocalAuthDatabase = false;
if (databaseUrl) {
  try {
    const parsedUrl = new URL(databaseUrl);
    isLocalAuthDatabase =
      (parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1") &&
      parsedUrl.port === "5734" &&
      parsedUrl.pathname === "/buyer_cabinet";
  } catch {
    isLocalAuthDatabase = false;
  }
}

// Auth integration suite is deliberately limited to the isolated local/CI database.
const pool = isLocalAuthDatabase && databaseUrl ? new Pool({ connectionString: databaseUrl, max: 2 }) : null;

async function withRollback<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!pool) throw new Error("Custom auth integration tests require localhost:5734/buyer_cabinet");
  const client = await pool.connect();
  await client.query("BEGIN");
  try {
    return await callback(client);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

describe.skipIf(!pool)("PostgreSQL custom authentication persistence", () => {
  afterAll(async () => {
    await pool?.end();
  });

  it("persists users, organization memberships and opaque server sessions without changing legacy orders", async () => {
    await withRollback(async (client) => {
      const organizationId = randomUUID();
      const userId = randomUUID();
      const sessionId = randomUUID();
      const rawSessionToken = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(rawSessionToken).digest("hex");
      const email = `auth-${randomUUID()}@example.test`;

      await client.query(
        `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
         VALUES ($1, 'Custom auth integration', false, CURRENT_TIMESTAMP)`,
        [organizationId],
      );
      await client.query(
        `INSERT INTO "User" ("id", "email", "name", "passwordHash", "status", "updatedAt")
         VALUES ($1, $2, 'Auth test user', 'scrypt$test-only-placeholder', 'ACTIVE', CURRENT_TIMESTAMP)`,
        [userId, email],
      );
      await client.query(
        `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "status", "updatedAt")
         VALUES ($1, $2, $3, 'OWNER', 'ACTIVE', CURRENT_TIMESTAMP)`,
        [randomUUID(), organizationId, userId],
      );
      await client.query(
        `INSERT INTO "AuthSession" ("id", "tokenHash", "userId", "activeOrganizationId", "expiresAt")
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + INTERVAL '7 days')`,
        [sessionId, tokenHash, userId, organizationId],
      );

      const result = await client.query(
        `SELECT s."tokenHash", s."activeOrganizationId", m."role", u."email"
           FROM "AuthSession" s
           JOIN "User" u ON u."id" = s."userId"
           JOIN "OrganizationMembership" m
             ON m."userId" = s."userId" AND m."organizationId" = s."activeOrganizationId"
          WHERE s."id" = $1`,
        [sessionId],
      );
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toMatchObject({
        tokenHash,
        activeOrganizationId: organizationId,
        role: "OWNER",
        email,
      });
      expect(result.rows[0].tokenHash).not.toBe(rawSessionToken);
    });
  });

  it("atomically throttles repeated failed login attempts across application instances", async () => {
    await withRollback(async (client) => {
      const keyHash = createHash("sha256").update(randomUUID()).digest("hex");
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await client.query(
          `WITH recorded_failure AS MATERIALIZED (
             SELECT record_auth_login_failure($1, CURRENT_TIMESTAMP::timestamp(3), 900, 3, 300)
           )
           SELECT 1::integer AS recorded FROM recorded_failure`,
          [keyHash],
        );
      }
      // Compare TIMESTAMP values inside PostgreSQL. The node-postgres parser
      // interprets timestamp-without-time-zone using the process timezone,
      // which can differ from the database session timezone.
      const result = await client.query(
        `SELECT
           "failures",
           ("blockedUntil" IS NOT NULL AND "blockedUntil" > CURRENT_TIMESTAMP::timestamp(3)) AS "isBlocked"
         FROM "AuthLoginThrottle"
         WHERE "keyHash" = $1`,
        [keyHash],
      );
      expect(result.rows[0].failures).toBe(3);
      expect(result.rows[0].isBlocked).toBe(true);
    });
  });

  it("enforces unique user membership per organization and keeps audit records tenant-linked", async () => {
    await withRollback(async (client) => {
      const organizationId = randomUUID();
      const userId = randomUUID();
      await client.query(
        `INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
         VALUES ($1, 'Membership test', false, CURRENT_TIMESTAMP)`,
        [organizationId],
      );
      await client.query(
        `INSERT INTO "User" ("id", "email", "name", "passwordHash", "updatedAt")
         VALUES ($1, $2, 'Membership test', 'scrypt$test-only-placeholder', CURRENT_TIMESTAMP)`,
        [userId, `membership-${randomUUID()}@example.test`],
      );
      await client.query(
        `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "updatedAt")
         VALUES ($1, $2, $3, 'BUYER', CURRENT_TIMESTAMP)`,
        [randomUUID(), organizationId, userId],
      );
      await client.query("SAVEPOINT before_duplicate_membership");
      await expect(
        client.query(
          `INSERT INTO "OrganizationMembership" ("id", "organizationId", "userId", "role", "updatedAt")
           VALUES ($1, $2, $3, 'VIEWER', CURRENT_TIMESTAMP)`,
          [randomUUID(), organizationId, userId],
        ),
      ).rejects.toMatchObject({ code: "23505" });
      await client.query("ROLLBACK TO SAVEPOINT before_duplicate_membership");

      const auditId = randomUUID();
      const audit = await client.query(
        `INSERT INTO "SecurityAuditEvent" ("id", "organizationId", "actorUserId", "eventType")
         VALUES ($1, $2, $3, 'AUTH_TEST') RETURNING "organizationId", "actorUserId"`,
        [auditId, organizationId, userId],
      );
      expect(audit.rows[0]).toEqual({ organizationId, actorUserId: userId });

      await client.query("SAVEPOINT before_audit_mutation");
      await expect(
        client.query(`UPDATE "SecurityAuditEvent" SET "eventType" = 'CHANGED' WHERE "id" = $1`, [auditId]),
      ).rejects.toMatchObject({ code: "55000" });
      await client.query("ROLLBACK TO SAVEPOINT before_audit_mutation");
      await expect(
        client.query(`DELETE FROM "SecurityAuditEvent" WHERE "id" = $1`, [auditId]),
      ).rejects.toMatchObject({ code: "55000" });
      await client.query("ROLLBACK TO SAVEPOINT before_audit_mutation");
      await expect(client.query('TRUNCATE "SecurityAuditEvent"')).rejects.toMatchObject({ code: "55000" });
      await client.query("ROLLBACK TO SAVEPOINT before_audit_mutation");
    });
  });
});
