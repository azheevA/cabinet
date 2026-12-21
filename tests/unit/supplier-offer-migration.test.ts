import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL(
    "../../prisma/migrations/20261221193000_add_supplier_offers_revisions_allocations/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const schemaSource = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
const seedSource = readFileSync(new URL("../../prisma/seed.ts", import.meta.url), "utf8");

const commercialModels = ["SupplierOffer", "OfferRevision", "ProcurementAllocation"];

describe("supplier offer and allocation migration", () => {
  it("creates persistent commercial models without importing training fixtures", () => {
    for (const model of commercialModels) {
      expect(migrationSql).toContain(`CREATE TABLE "${model}"`);
      expect(schemaSource).toContain(`model ${model} {`);
    }

    expect(migrationSql).not.toMatch(/INSERT\s+INTO\s+"(?:Supplier|SupplierOffer|OfferRevision|ProcurementAllocation)"/i);
    expect(migrationSql).not.toContain("training-supplier-");
    expect(seedSource).not.toContain("tx.supplier.upsert");
    expect(seedSource).not.toContain("tx.supplierOffer.create");
  });

  it("enforces tenant boundaries from offers to request items and suppliers", () => {
    expect(migrationSql).toContain('"SupplierOffer_requestItem_fkey"');
    expect(migrationSql).toContain('"SupplierOffer_supplier_fkey"');
    expect(migrationSql).toContain('CHECK ("requestItemOrganizationId" = "organizationId")');
    expect(migrationSql).toContain('CHECK ("supplierOrganizationId" = "organizationId")');
    expect(schemaSource).toContain(
      "references: [id, organizationId], onDelete: Restrict",
    );
    expect(schemaSource).toContain("@@unique([id, procurementRequestItemId, organizationId])");
  });

  it("stores numbered immutable offer revisions with validated commercial terms", () => {
    expect(migrationSql).toContain('"OfferRevision_supplierOffer_fkey"');
    expect(migrationSql).toContain('"OfferRevision_supplierOfferId_revisionNumber_key"');
    expect(migrationSql).toContain('"OfferRevision_number_check" CHECK ("revisionNumber" > 0)');
    expect(migrationSql).toContain('"OfferRevision_price_check" CHECK ("unitPriceKopecks" >= 0)');
    expect(migrationSql).toContain('CREATE TRIGGER "OfferRevision_immutable"');
    expect(migrationSql).toContain("BEFORE UPDATE OR DELETE ON \"OfferRevision\"");
    expect(migrationSql).toContain('CREATE TRIGGER "OfferRevision_validate_parent"');
    expect(migrationSql).toContain('MAX(revision."revisionNumber"), 0) + 1');
    expect(migrationSql).toContain('NEW."revisionNumber" <> next_revision_number');
    expect(schemaSource).toContain("enum OfferCompatibility");
    expect(schemaSource).toContain("@@unique([supplierOfferId, revisionNumber])");
  });

  it("binds every allocation to the exact supplier offer and its exact revision", () => {
    expect(migrationSql).toContain('"ProcurementAllocation_supplierOffer_fkey"');
    expect(migrationSql).toContain('"ProcurementAllocation_offerRevision_fkey"');
    expect(migrationSql).toContain(
      'CHECK ("revisionSupplierOfferId" = "supplierOfferId")',
    );
    expect(migrationSql).toContain(
      '"ProcurementAllocation_org_item_offer_key"',
    );
    expect(schemaSource).toContain("revisionSupplierOfferId");
    expect(schemaSource).toContain("references: [id, supplierOfferId, organizationId]");
  });

  it("serializes allocations per request line and enforces quantity, stock, minimum lot and expiry", () => {
    expect(migrationSql).toContain('CREATE TRIGGER "ProcurementAllocation_validate"');
    expect(migrationSql).toContain('FOR UPDATE;');
    expect(migrationSql).toContain('SUM(allocation."quantity")');
    expect(migrationSql).toContain('NEW."quantity" < minimum_quantity');
    expect(migrationSql).toContain('NEW."quantity" > available_quantity');
    expect(migrationSql).toContain('allocated_quantity + NEW."quantity" > requested_quantity');
    expect(migrationSql).toContain('make_interval(days => validity_days)');
    expect(migrationSql).toContain("'COMPLETED', 'CANCELLED'");
  });

  it("preserves request-line snapshots and prevents withdrawing an allocated offer", () => {
    expect(migrationSql).toContain('CREATE TRIGGER "ProcurementRequestItem_snapshot_immutable"');
    expect(migrationSql).toContain('CREATE TRIGGER "SupplierOffer_validate_parent"');
    expect(migrationSql).toContain('CREATE TRIGGER "SupplierOffer_update_guard"');
    expect(migrationSql).toContain("Remove the offer allocation before withdrawing this supplier offer.");
    expect(migrationSql).toContain("A withdrawn supplier offer cannot be reactivated; create a new offer.");
    expect(migrationSql).not.toMatch(/DROP\s+TABLE\s+"(?:Order|OrderItem|Payer|Invoice|ProcurementRequest|ProcurementRequestItem)"/i);
    expect(migrationSql).not.toMatch(/DELETE\s+FROM\s+"(?:Order|OrderItem|Payer|Invoice|ProcurementRequest|ProcurementRequestItem)"/i);
  });
});
