import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL(
    "../../prisma/migrations/20261221190000_add_procurement_requests/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const schemaSource = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
const seedSource = readFileSync(new URL("../../prisma/seed.ts", import.meta.url), "utf8");

const demoOrganizationId = "10000000-0000-4000-8000-000000000001";

describe("procurement request migration", () => {
  it("creates procurement request tables and a bounded request lifecycle", () => {
    expect(migrationSql).toContain('CREATE TYPE "ProcurementRequestStatus"');
    expect(migrationSql).toContain("'DRAFT'");
    expect(migrationSql).toContain("'IN_PROGRESS'");
    expect(migrationSql).toContain("'COMPLETED'");
    expect(migrationSql).toContain("'CANCELLED'");
    expect(migrationSql).toContain('CREATE TABLE "ProcurementRequest"');
    expect(migrationSql).toContain('CREATE TABLE "ProcurementRequestItem"');
    expect(migrationSql).toContain('"ProcurementRequest_cycleNumber_check" CHECK ("cycleNumber" > 0)');
    expect(migrationSql).toContain('"ProcurementRequestItem_quantity_check" CHECK ("requestedQuantity" > 0)');
    expect(migrationSql).toContain('"ProcurementRequestItem_position_check" CHECK ("position" > 0)');
  });

  it("prevents duplicate cycle numbers while permitting later cycles", () => {
    expect(migrationSql).toContain(
      '"ProcurementRequest_organizationId_orderId_cycleNumber_key"',
    );
    expect(schemaSource).toContain("@@unique([organizationId, orderId, cycleNumber])");
    expect(schemaSource).toContain("cycleNumber    Int");
  });

  it("enforces tenant, source-order, and source-item consistency with composite foreign keys", () => {
    expect(migrationSql).toContain('"ProcurementRequest_orderId_organizationId_fkey"');
    expect(migrationSql).toContain('"ProcurementRequestItem_request_fkey"');
    expect(migrationSql).toContain('"ProcurementRequestItem_sourceOrderItem_fkey"');
    expect(migrationSql).toContain(
      'CHECK ("requestOrderId" = "sourceOrderId")',
    );
    expect(migrationSql).toContain('"OrderItem_id_orderId_key"');
    expect(schemaSource).toContain(
      "references: [id, organizationId, orderId]",
    );
    expect(schemaSource).toContain(
      "references: [id, orderId]",
    );
  });

  it("backfills only the known demo order and keeps the original OrderItem UUID", () => {
    expect(migrationSql).toContain(demoOrganizationId);
    expect(migrationSql).toContain('order_record."number" = \'853933\'');
    expect(migrationSql).toContain('source_item."id"');
    expect(migrationSql).toContain('source_item."position"');
    expect(migrationSql).toContain('source_item."quantity"');
    expect(migrationSql).toContain('source_item."unit"');
    expect(migrationSql).toContain("gen_random_uuid()::text");
    expect(migrationSql).toContain('ON CONFLICT ("procurementRequestId", "sourceOrderItemId") DO NOTHING');
    expect(migrationSql).not.toMatch(/DROP\s+TABLE\s+"(?:Order|OrderItem|Payer|Invoice)"/i);
    expect(migrationSql).not.toMatch(/DELETE\s+FROM\s+"(?:Order|OrderItem|Payer|Invoice)"/i);
  });

  it("keeps the demo seed idempotent and snapshots source item IDs and requested values", () => {
    expect(seedSource).toContain("tx.procurementRequest.upsert");
    expect(seedSource).toContain("organizationId_orderId_cycleNumber");
    expect(seedSource).toContain("tx.procurementRequestItem.upsert");
    expect(seedSource).toContain("procurementRequestId_sourceOrderItemId");
    expect(seedSource).toContain("sourceOrderItemId: item.databaseId");
    expect(seedSource).toContain("requestedQuantity: item.quantity");
    expect(seedSource).toContain("sourceOrderId: seededOrder.id");
    expect(seedSource).toContain("tx.procurementRequestItem.deleteMany");
    expect(seedSource).not.toContain("tx.supplier.upsert");
  });
});
