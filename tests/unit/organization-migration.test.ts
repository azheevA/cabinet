import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL(
    "../../prisma/migrations/20261221183000_add_organizations_and_suppliers/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const seedSource = readFileSync(new URL("../../prisma/seed.ts", import.meta.url), "utf8");

const demoOrganizationId = "10000000-0000-4000-8000-000000000001";

describe("organization and supplier migration", () => {
  it("creates the demo organization before a guarded backfill of the known fixture", () => {
    const organizationInsert = migrationSql.indexOf('INSERT INTO "Organization"');
    const addOrganizationId = migrationSql.indexOf(
      'ALTER TABLE "Order" ADD COLUMN "organizationId" TEXT',
    );
    const backfillOrders = migrationSql.indexOf('UPDATE "Order"');
    const requireOrganizationId = migrationSql.indexOf(
      'ALTER TABLE "Order" ALTER COLUMN "organizationId" SET NOT NULL',
    );

    expect(organizationInsert).toBeGreaterThanOrEqual(0);
    expect(addOrganizationId).toBeGreaterThan(organizationInsert);
    expect(backfillOrders).toBeGreaterThan(addOrganizationId);
    expect(requireOrganizationId).toBeGreaterThan(backfillOrders);
    expect(migrationSql).toContain(demoOrganizationId);
    expect(migrationSql).toContain("order_record.\"number\" = '853933'");
    expect(migrationSql).toContain('payer."isFictional" = true');
    expect(migrationSql).toContain('invoice."isTraining" = true');
    expect(migrationSql).toContain("Cannot safely assign an organization to every legacy Order");
    expect(migrationSql).toContain("BEGIN;");
    expect(migrationSql).toContain("COMMIT;");
  });

  it("enforces organization foreign keys and prepares tenant-scoped references", () => {
    expect(migrationSql).toContain('"Order_organizationId_fkey"');
    expect(migrationSql).toContain('"Supplier_organizationId_fkey"');
    expect(migrationSql).toContain('"Order_id_organizationId_key"');
    expect(migrationSql).toContain('"Supplier_id_organizationId_key"');
    expect(migrationSql).toContain("ON DELETE RESTRICT ON UPDATE CASCADE");
  });

  it("does not fabricate suppliers or recreate existing business records", () => {
    expect(migrationSql).not.toContain('INSERT INTO "Supplier"');
    expect(migrationSql).not.toMatch(/DROP\s+TABLE\s+"(?:Order|OrderItem|Payer|Invoice)"/i);
    expect(migrationSql).not.toMatch(/DELETE\s+FROM\s+"(?:Order|OrderItem|Payer|Invoice)"/i);
  });

  it("uses the same stable demo organization ID in the seed", () => {
    expect(seedSource).toContain(`const DEMO_ORGANIZATION_ID = "${demoOrganizationId}"`);
    expect(seedSource).toContain("organizationId: demoOrganization.id");
  });
});
