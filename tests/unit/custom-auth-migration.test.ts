import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL("../../prisma/migrations/20261224120000_add_custom_authentication/migration.sql", import.meta.url),
  "utf8",
).replace(/\r\n?/g, "\n");
const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const bootstrap = readFileSync(new URL("../../scripts/create-initial-owner.ts", import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const rateLimit = readFileSync(new URL("../../src/shared/lib/auth/rate-limit.ts", import.meta.url), "utf8");
const invitationRoute = readFileSync(new URL("../../app/api/auth/invitations/route.ts", import.meta.url), "utf8");
const passwordResetRoute = readFileSync(new URL("../../app/api/auth/password-reset/route.ts", import.meta.url), "utf8");
const authService = readFileSync(new URL("../../src/shared/lib/auth/service.ts", import.meta.url), "utf8");

const models = [
  "User",
  "OrganizationMembership",
  "AuthSession",
  "OrganizationInvitation",
  "PasswordResetToken",
  "AuthLoginThrottle",
  "SecurityAuditEvent",
];

describe("custom authentication schema and migration", () => {
  it("creates the complete identity, membership, session, invitation and audit models", () => {
    for (const model of models) {
      expect(migrationSql).toContain(`CREATE TABLE "${model}"`);
      expect(schema).toContain(`model ${model} {`);
    }
    for (const enumName of ["UserStatus", "MembershipStatus", "OrganizationRole"]) {
      expect(migrationSql).toContain(`CREATE TYPE "${enumName}" AS ENUM`);
      expect(schema).toContain(`enum ${enumName} {`);
    }
  });

  it("stores password/session/invitation/reset secrets only as one-way verifiers", () => {
    expect(schema).toContain("passwordHash          String");
    expect(schema).toContain("tokenHash             String        @unique");
    expect(migrationSql).toContain('"AuthSession_tokenHash_key"');
    expect(migrationSql).toContain('"OrganizationInvitation_tokenHash_key"');
    expect(migrationSql).toContain('"PasswordResetToken_tokenHash_key"');
    expect(migrationSql).not.toContain('"password" TEXT');
    expect(bootstrap).toContain("hashPassword(password)");
    expect(bootstrap).toContain("setRawMode(true)");
    expect(bootstrap).toContain("Для bootstrap задайте обе переменные DATABASE_URL и DATABASE_URL_UNPOOLED");
    expect(bootstrap).toMatch(/pg_advisory_xact_lock\(\s*hashtextextended\(/);
  });

  it("keeps PostgreSQL void-returning auth functions behind Prisma-readable scalar CTEs", () => {
    expect(bootstrap).toContain("WITH bootstrap_lock AS MATERIALIZED");
    expect(bootstrap).toContain("SELECT 1::integer AS locked FROM bootstrap_lock");
    expect(rateLimit).toContain("WITH recorded_failure AS MATERIALIZED");
    expect(rateLimit).toContain("SELECT 1::integer AS recorded FROM recorded_failure");
    expect(rateLimit).toMatch(/WITH recorded_failure AS MATERIALIZED\s*\(\s*SELECT record_auth_login_failure\(/);
  });

  it("uses tenant-scoped memberships and active organization session pointers", () => {
    expect(migrationSql).toContain('"OrganizationMembership_organizationId_userId_key"');
    expect(migrationSql).toContain('"AuthSession_activeOrganizationId_fkey"');
    expect(schema).toContain("@@unique([organizationId, userId])");
    expect(schema).toContain("activeOrganizationId  String?");
  });

  it("adds persistent login throttling and the shared atomic failure recorder", () => {
    expect(migrationSql).toContain('CREATE TABLE "AuthLoginThrottle"');
    expect(migrationSql).toContain("CREATE OR REPLACE FUNCTION record_auth_login_failure(");
    expect(migrationSql).toContain("ON CONFLICT (\"keyHash\") DO UPDATE SET");
    expect(migrationSql).toContain('"blockedUntil"');
  });

  it("does not rewrite or delete existing order and procurement data", () => {
    expect(migrationSql).not.toMatch(/DROP\s+TABLE\s+"(?:Organization|Order|OrderItem|Payer|Invoice|Supplier|SupplierPurchaseOrder)"/i);
    expect(migrationSql).not.toMatch(/DELETE\s+FROM\s+"(?:Order|OrderItem|Payer|Invoice|SupplierPurchaseOrder)"/i);
    expect(migrationSql).not.toMatch(/ALTER\s+TABLE\s+"Order"/i);
  });

  it("keeps bearer links host-independent and attributes reset completion to the account owner", () => {
    expect(invitationRoute).toContain('const invitationPath = `/invite/accept#token=');
    expect(invitationRoute).not.toContain('new URL("/invite/accept", request.url)');
    expect(passwordResetRoute).toContain('const resetPath = `/reset-password#token=');
    expect(passwordResetRoute).not.toContain('new URL("/reset-password", request.url)');
    expect(authService).toContain('eventType: "PASSWORD_RESET_COMPLETED"');
    expect(authService).toContain('actorUserId: reset.userId');
    expect(authService).toContain('resetIssuedByUserId: reset.createdByUserId');
  });

  it("keeps security audit history append-only and prevents deleting referenced identities", () => {
    expect(migrationSql).toContain('FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT');
    expect(migrationSql).toContain('FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT');
    expect(migrationSql).toContain('CREATE TRIGGER "SecurityAuditEvent_immutable"');
    expect(migrationSql).toContain('CREATE TRIGGER "SecurityAuditEvent_no_truncate"');
    expect(migrationSql).toContain('BEFORE TRUNCATE ON "SecurityAuditEvent"');
    expect(migrationSql).toContain('FOR EACH STATEMENT EXECUTE FUNCTION reject_security_audit_event_mutation()');
    expect(schema).toContain('onDelete: Restrict');
    expect(schema).toContain("model SecurityAuditEvent {");
  });
});
