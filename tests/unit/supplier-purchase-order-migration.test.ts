import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL(
    "../../prisma/migrations/20261221200000_add_supplier_purchase_orders/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const schemaSource = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
const generationSource = readFileSync(
  new URL("../../src/entities/procurement/api/generate-supplier-purchase-orders.ts", import.meta.url),
  "utf8",
);

const purchaseOrderModels = ["SupplierPurchaseOrder", "SupplierPurchaseOrderItem"];

describe("supplier purchase order migration", () => {
  it("creates tenant-scoped purchase order models and relations", () => {
    for (const model of purchaseOrderModels) {
      expect(migrationSql).toContain(`CREATE TABLE "${model}"`);
      expect(schemaSource).toContain(`model ${model} {`);
    }

    expect(migrationSql).toContain('"SupplierPurchaseOrder_request_fkey"');
    expect(migrationSql).toContain('"SupplierPurchaseOrder_supplier_fkey"');
    expect(migrationSql).toContain('"SupplierPurchaseOrder_requestTenant_check"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_order_fkey"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_allocation_fkey"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_allocationTenant_check"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_requestItemTenant_check"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_revisionTenant_check"');
    expect(schemaSource).toContain("SupplierPurchaseOrderStatus");
  });

  it("generates unique human-readable numbers from a database sequence", () => {
    expect(migrationSql).toContain('CREATE SEQUENCE "SupplierPurchaseOrder_orderNumber_seq"');
    expect(migrationSql).toContain('CREATE FUNCTION "generate_supplier_purchase_order_number"()');
    expect(migrationSql).toContain("nextval('");
    expect(schemaSource).toContain('dbgenerated("generate_supplier_purchase_order_number()")');
  });

  it("enforces one purchase order per supplier and procurement cycle", () => {
    expect(migrationSql).toContain('"SupplierPurchaseOrder_request_supplier_key"');
    expect(migrationSql).toContain('ON CONFLICT ("organizationId", "procurementRequestId", "supplierId") DO NOTHING');
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_allocation_key"');
    expect(migrationSql).toContain('ON CONFLICT ("allocationId", "allocationOrganizationId") DO NOTHING');
  });

  it("models the allocation one-to-one relation with a compound unique key", () => {
    const itemModel = schemaSource.split("model SupplierPurchaseOrderItem {")[1]?.split("\n}")[0] ?? "";

    expect(itemModel).toContain(
      '@@unique([allocationId, allocationOrganizationId], map: "SupplierPurchaseOrderItem_allocation_key")',
    );
    expect(itemModel).not.toMatch(/allocationId\s+String\s+@unique/);
    expect(migrationSql).toMatch(
      /CREATE UNIQUE INDEX "SupplierPurchaseOrderItem_allocation_key"\s+ON "SupplierPurchaseOrderItem"\("allocationId", "allocationOrganizationId"\);/,
    );
    expect(migrationSql).toContain(
      'ON CONFLICT ("allocationId", "allocationOrganizationId") DO NOTHING',
    );
  });

  it("serializes generation and returns existing orders on repeat calls", () => {
    expect(migrationSql).toContain('CREATE FUNCTION "generate_supplier_purchase_orders"');
    expect(migrationSql).toContain('FOR UPDATE OF request');
    expect(migrationSql).toContain("request_record.\"status\" = 'COMPLETED'");
    expect(migrationSql).toContain('RETURN QUERY');
    expect(generationSource).toContain('"generate_supplier_purchase_orders"');
    expect(generationSource).toContain('import "server-only"');
    expect(generationSource).toContain('"totalKopecks"::TEXT AS "totalKopecks"');
  });

  it("requires complete allocation and a currently valid confirmed offer revision", () => {
    expect(migrationSql).toContain("Every procurement request item must be fully allocated");
    expect(migrationSql).toContain("revision.\"compatibility\" <> 'CONFIRMED'");
    expect(migrationSql).toContain("expected_offer_status <> 'ACTIVE'");
    expect(migrationSql).toContain("revision.\"validityDays\"");
    expect(migrationSql).toContain("revision.\"availableQuantity\"");
    expect(migrationSql).toContain("revision.\"minOrderQuantity\"");
  });

  it("stores exact supplier, source item, allocation and offer revision snapshots", () => {
    for (const field of [
      '"supplierName"', '"supplierInn"', '"supplierAddress"', '"currency"',
      '"sourceOrderItemId"', '"clientName"', '"productName"', '"supplierSku"',
      '"unitPriceKopecks"', '"lineTotalKopecks"', '"shippingEta"',
      '"offerRevisionNumber"', '"offerRevisionCreatedAt"',
    ]) {
      expect(migrationSql).toContain(field);
    }
    expect(migrationSql).toContain('Purchase order item snapshots must exactly match');
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_immutable"');
  });

  it("uses distinct names for the header CHECK constraint and deferred total trigger", () => {
    expect(migrationSql).toContain('CONSTRAINT "SupplierPurchaseOrder_total_check"');
    expect(migrationSql).toContain('CREATE CONSTRAINT TRIGGER "SupplierPurchaseOrder_total_deferred_trigger"');
    expect(migrationSql).not.toContain('CREATE CONSTRAINT TRIGGER "SupplierPurchaseOrder_total_check"');
  });

  it("maps the compound purchase-order unique index to a PostgreSQL-safe name", () => {
    expect(schemaSource).toContain(
      '@@unique([id, organizationId, procurementRequestId], map: "SupplierPurchaseOrder_id_org_request_key")',
    );
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "SupplierPurchaseOrder_id_org_request_key"',
    );
    expect(migrationSql).not.toContain('SupplierPurchaseOrder_id_organizationId_procurementRequestId_key');
  });

  it("keeps totals exact and prevents overflow beyond BIGINT", () => {
    expect(migrationSql).toContain('"SupplierPurchaseOrderItem_parent_total_check"');
    expect(migrationSql).toContain('item_total <> NEW."totalKopecks"::NUMERIC');
    expect(migrationSql).toContain('9223372036854775807::NUMERIC');
    expect(migrationSql).toContain('"quantity"::BIGINT * "unitPriceKopecks"::BIGINT');
  });

  it("protects request completion and purchase order lifecycle transitions", () => {
    expect(migrationSql).toContain('"ProcurementRequest_status_guard"');
    expect(migrationSql).toContain('Every procurement allocation must be represented');
    expect(migrationSql).toContain('"SupplierPurchaseOrder_update_guard"');
    expect(migrationSql).toContain('Invalid supplier purchase order status transition');
    expect(migrationSql).toContain('"SupplierPurchaseOrder_delete_guard"');
  });

  it("does not backfill training offers or purchase orders", () => {
    const setupSql = migrationSql.slice(0, migrationSql.indexOf('CREATE FUNCTION "generate_supplier_purchase_orders"'));
    expect(setupSql).not.toMatch(/INSERT\s+INTO\s+"(?:Supplier|SupplierOffer|OfferRevision|ProcurementAllocation|SupplierPurchaseOrder)"\s*\(/i);
    expect(migrationSql).not.toContain("demo-offers");
    expect(migrationSql).not.toContain("training-supplier-");
  });
});
