import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL(
    "../../prisma/migrations/20261223120000_add_supplier_receipts_and_po_events/migration.sql",
    import.meta.url,
  ),
  "utf8",
).replace(/\r\n?/g, "\n");
const schemaSource = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const generationTestSource = readFileSync(
  new URL("../integration/supplier-purchase-order-generation.test.ts", import.meta.url),
  "utf8",
).replace(/\r\n?/g, "\n");

const receiptModels = [
  "SupplierReceipt",
  "SupplierReceiptItem",
  "SupplierDiscrepancy",
  "SupplierPurchaseOrderEvent",
];

describe("supplier receipt and purchase-order event migration", () => {
  it("creates receipt, discrepancy and append-only event models with matching Prisma enums", () => {
    for (const model of receiptModels) {
      expect(migrationSql).toContain(`CREATE TABLE "${model}"`);
      expect(schemaSource).toContain(`model ${model} {`);
    }

    for (const enumName of [
      "SupplierReceiptStatus",
      "SupplierDiscrepancyKind",
      "SupplierDiscrepancyStatus",
      "SupplierPurchaseOrderEventType",
    ]) {
      expect(migrationSql).toContain(`CREATE TYPE "${enumName}" AS ENUM`);
      expect(schemaSource).toContain(`enum ${enumName} {`);
    }

    expect(migrationSql).toContain("'DRAFT'");
    expect(migrationSql).toContain("'POSTED'");
    expect(migrationSql).toContain("'VOIDED'");
    expect(migrationSql).toContain("'SHORTAGE'");
    expect(migrationSql).toContain("'DAMAGE'");
    expect(migrationSql).toContain("'QUALITY'");
    expect(migrationSql).toContain("'WRONG_ITEM'");
    expect(migrationSql).toContain("GREATEST(8, length(sequence_value::text))");
  });

  it("uses tenant-safe composite foreign keys for receipts, receipt items and events", () => {
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "SupplierPurchaseOrder_id_org_key"');
    expect(schemaSource).toContain(
      '@@unique([id, organizationId], map: "SupplierPurchaseOrder_id_org_key")',
    );
    expect(migrationSql).toContain('"SupplierReceipt_organization_fkey"');
    expect(migrationSql).toContain('"SupplierReceipt_purchaseOrder_fkey"');
    expect(migrationSql).toContain(
      'FOREIGN KEY ("supplierPurchaseOrderId", "organizationId")\n    REFERENCES "SupplierPurchaseOrder"("id", "organizationId")',
    );
    expect(migrationSql).toContain('"SupplierReceiptItem_receipt_fkey"');
    expect(migrationSql).toContain('"SupplierReceiptItem_purchaseOrderItem_fkey"');
    expect(migrationSql).toContain('"SupplierDiscrepancy_receiptItem_fkey"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderEvent_organization_fkey"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderEvent_purchaseOrder_fkey"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderEvent_receipt_fkey"');
    expect(migrationSql).toContain(
      'FOREIGN KEY ("supplierReceiptId", "organizationId", "supplierPurchaseOrderId")\n    REFERENCES "SupplierReceipt"("id", "organizationId", "supplierPurchaseOrderId")',
    );
    expect(schemaSource).toContain(
      'fields: [supplierReceiptId, organizationId, supplierPurchaseOrderId], references: [id, organizationId, supplierPurchaseOrderId]',
    );
  });

  it("cleans up generated append-only PO events only in the isolated integration fixture", () => {
    const cleanupStart = generationTestSource.indexOf("async function cleanupCommittedFixture");
    const disableEventGuard = generationTestSource.indexOf(
      'ALTER TABLE "SupplierPurchaseOrderEvent" DISABLE TRIGGER "SupplierPurchaseOrderEvent_immutable"',
      cleanupStart,
    );
    const deleteEvents = generationTestSource.indexOf(
      'DELETE FROM "SupplierPurchaseOrderEvent" WHERE "organizationId" = $1',
      cleanupStart,
    );
    const deletePurchaseOrders = generationTestSource.indexOf(
      'DELETE FROM "SupplierPurchaseOrder" WHERE "organizationId" = $1',
      cleanupStart,
    );
    const enableEventGuard = generationTestSource.indexOf(
      'ALTER TABLE "SupplierPurchaseOrderEvent" ENABLE TRIGGER "SupplierPurchaseOrderEvent_immutable"',
      cleanupStart,
    );

    expect(cleanupStart).toBeGreaterThanOrEqual(0);
    expect(disableEventGuard).toBeGreaterThan(cleanupStart);
    expect(deleteEvents).toBeGreaterThan(disableEventGuard);
    expect(deletePurchaseOrders).toBeGreaterThan(deleteEvents);
    expect(enableEventGuard).toBeGreaterThan(deletePurchaseOrders);
  });

  it("keeps expected, received, accepted and rejected quantities internally consistent", () => {
    expect(migrationSql).toContain('CHECK ("expectedQuantity" > 0)');
    expect(migrationSql).toContain(
      'CHECK ("receivedQuantity" >= 0 AND "receivedQuantity" <= "expectedQuantity")',
    );
    expect(migrationSql).toContain('CHECK ("acceptedQuantity" >= 0)');
    expect(migrationSql).toContain('CHECK ("rejectedQuantity" >= 0)');
    expect(migrationSql).toContain(
      'CHECK ("acceptedQuantity" + "rejectedQuantity" = "receivedQuantity")',
    );
    expect(migrationSql).toContain("The expected quantity on a receipt exceeds the outstanding purchase-order quantity.");
    expect(migrationSql).toContain("Receipt discrepancies do not reconcile with expected, received and rejected quantities.");
  });

  it("creates receipts through an organization-scoped idempotency function", () => {
    expect(migrationSql).toContain('CREATE FUNCTION "create_supplier_receipt"(');
    expect(migrationSql).toContain('UNIQUE ("organizationId", "idempotencyKey")');
    expect(migrationSql).toContain(
      'ON CONFLICT ("organizationId", "idempotencyKey") DO NOTHING',
    );
    expect(migrationSql).toContain("The idempotency key is already associated with another purchase order.");
    expect(migrationSql).toContain("RECEIPT_CREATED");
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "SupplierPurchaseOrderEvent_receipt_created_key"');
  });

  it("posts each receipt once and derives purchase-order fulfillment from cumulative posted quantities", () => {
    expect(migrationSql).toContain('CREATE FUNCTION "post_supplier_receipt"(');
    expect(migrationSql).toContain("receipt_record.\"status\" = 'POSTED'");
    expect(migrationSql).toContain("Only a draft supplier receipt can be posted.");
    expect(migrationSql).toContain("PARTIALLY_FULFILLED requires at least one received unit and at least one outstanding unit.");
    expect(migrationSql).toContain("FULFILLED requires every purchase-order item to be fully received.");
    expect(migrationSql).toContain("Draft supplier receipts must be voided before the purchase order can be fulfilled.");
    expect(migrationSql).toContain("Fulfillment status can only be changed by posting a supplier receipt.");
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "SupplierPurchaseOrderEvent_receipt_posted_key"');
    expect(migrationSql).toContain('"SupplierPurchaseOrderEvent_receipt_voided_key"');
    expect(generationTestSource).toContain('"fulfillment_requires_receipt"');
  });

  it("keeps receipts and events immutable after posting and supports explicit draft voiding", () => {
    expect(migrationSql).toContain('"SupplierReceipt_update_guard"');
    expect(migrationSql).toContain('"SupplierReceipt_delete_guard"');
    expect(migrationSql).toContain("Posted or voided supplier receipts are immutable.");
    expect(migrationSql).toContain("Supplier receipts are audit records; void a draft instead of deleting it.");
    expect(migrationSql).toContain("Receipt-line identity and purchase-order links are immutable.");
    expect(migrationSql).toContain("Discrepancy identity and receipt links are immutable.");
    expect(migrationSql).toContain('CREATE FUNCTION "void_supplier_receipt"(');
    expect(migrationSql).toContain("A supplier receipt must be created as a draft and posted only through the receipt-posting function.");
    expect(migrationSql).toContain("Discrepancies on voided receipts are historical records and cannot be changed.");
    expect(migrationSql).toContain("A reason is required to void a supplier receipt.");
    expect(migrationSql).toContain('"SupplierPurchaseOrderEvent_immutable"');
    expect(migrationSql).toContain("Supplier purchase order events are append-only and cannot be changed or deleted.");
  });

  it("records discrepancy creation and one-time resolution as purchase-order events", () => {
    expect(migrationSql).toContain("'DISCREPANCY_RECORDED'");
    expect(migrationSql).toContain("'DISCREPANCY_RESOLVED'");
    expect(migrationSql).toContain('"SupplierDiscrepancy_recorded_event"');
    expect(migrationSql).toContain('"SupplierDiscrepancy_resolution_event"');
    expect(migrationSql).toContain("A posted discrepancy may only be resolved or waived once; its reported facts are immutable.");
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "SupplierPurchaseOrderEvent_discrepancy_recorded_key"');
  });

  it("adds supplier reference and event relations without weakening the original purchase-order snapshots", () => {
    expect(migrationSql).toContain('ADD COLUMN "supplierReference" TEXT');
    expect(migrationSql).toContain("A supplier reference can be recorded once after the purchase order is issued.");
    expect(migrationSql).toContain('"SupplierPurchaseOrder_event_insert"');
    expect(migrationSql).toContain('"SupplierPurchaseOrder_event_update"');
    expect(migrationSql).toContain("Supplier purchase order identity and commercial snapshots are immutable.");
    expect(migrationSql).toContain("A cancellation reason is required.");
    expect(migrationSql).toContain("NULLIF(current_setting('buyer_cabinet.event_reason', true), '') IS NULL");
    expect(schemaSource).toContain("supplierReference        String?");
    expect(schemaSource).toContain('@@unique([id, organizationId, procurementRequestId], map: "SupplierPurchaseOrder_id_org_request_key")');
  });

  it("does not add public APIs or treat opaque actor references as authentication", () => {
    expect(schemaSource).toContain("actorReference          String?");
    expect(schemaSource).toContain('@default(dbgenerated("clock_timestamp()")) @db.Timestamp(6)');
    expect(migrationSql).toContain('"occurredAt" TIMESTAMP(6) NOT NULL DEFAULT clock_timestamp()');
    expect(migrationSql).toContain('"actorReference" TEXT');
    expect(migrationSql).not.toContain("CREATE POLICY");
    expect(migrationSql).not.toContain("CREATE ROLE");
  });
});
