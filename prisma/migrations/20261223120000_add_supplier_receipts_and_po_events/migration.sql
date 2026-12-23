-- Add an append-only supplier purchase-order event log and idempotent receipt posting.
-- Fulfillment status is derived from posted receipt quantities, never assigned manually.
BEGIN;

CREATE TYPE "SupplierReceiptStatus" AS ENUM (
    'DRAFT',
    'POSTED',
    'VOIDED'
);

CREATE TYPE "SupplierDiscrepancyKind" AS ENUM (
    'SHORTAGE',
    'DAMAGE',
    'QUALITY',
    'WRONG_ITEM',
    'OTHER'
);

CREATE TYPE "SupplierDiscrepancyStatus" AS ENUM (
    'OPEN',
    'RESOLVED',
    'WAIVED'
);

CREATE TYPE "SupplierPurchaseOrderEventType" AS ENUM (
    'CREATED',
    'ISSUED',
    'ACKNOWLEDGED',
    'CANCELLED',
    'SUPPLIER_REFERENCE_RECORDED',
    'RECEIPT_CREATED',
    'RECEIPT_POSTED',
    'RECEIPT_VOIDED',
    'DISCREPANCY_RECORDED',
    'PARTIALLY_FULFILLED',
    'FULFILLED',
    'DISCREPANCY_RESOLVED'
);

ALTER TABLE "SupplierPurchaseOrder"
    ADD COLUMN "supplierReference" TEXT;

-- The receipt and event tenant-scoped foreign keys reference this exact compound key.
CREATE UNIQUE INDEX "SupplierPurchaseOrder_id_org_key"
    ON "SupplierPurchaseOrder"("id", "organizationId");

CREATE SEQUENCE "SupplierReceipt_receiptNumber_seq" AS BIGINT START WITH 1;

CREATE FUNCTION "generate_supplier_receipt_number"()
RETURNS TEXT
LANGUAGE SQL
VOLATILE
AS $$
    SELECT 'RCV-' || to_char(CURRENT_DATE, 'YYYYMMDD') || '-' ||
           lpad(sequence_value::text, GREATEST(8, length(sequence_value::text)), '0')
      FROM (SELECT nextval('"SupplierReceipt_receiptNumber_seq"'::regclass) AS sequence_value) next_value
$$;

-- Composite uniqueness lets receipt lines prove that a purchase-order item belongs
-- to the exact purchase order and tenant referenced by the receipt.
CREATE UNIQUE INDEX "SupplierPurchaseOrderItem_id_org_order_key"
    ON "SupplierPurchaseOrderItem"("id", "organizationId", "supplierPurchaseOrderId");

CREATE TABLE "SupplierReceipt" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierPurchaseOrderId" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL DEFAULT "generate_supplier_receipt_number"(),
    "idempotencyKey" TEXT NOT NULL,
    "supplierDocumentNumber" TEXT,
    "status" "SupplierReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupplierReceipt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierReceipt_number_key" UNIQUE ("receiptNumber"),
    CONSTRAINT "SupplierReceipt_org_idempotency_key" UNIQUE ("organizationId", "idempotencyKey"),
    CONSTRAINT "SupplierReceipt_id_org_po_key" UNIQUE ("id", "organizationId", "supplierPurchaseOrderId"),
    CONSTRAINT "SupplierReceipt_number_check" CHECK ("receiptNumber" ~ '^RCV-[0-9]{8}-[0-9]{8,}$'),
    CONSTRAINT "SupplierReceipt_idempotencyKey_check" CHECK (length(btrim("idempotencyKey")) > 0),
    CONSTRAINT "SupplierReceipt_supplierDocumentNumber_check"
        CHECK ("supplierDocumentNumber" IS NULL OR length(btrim("supplierDocumentNumber")) > 0),
    CONSTRAINT "SupplierReceipt_status_postedAt_check"
        CHECK (("status" IN ('DRAFT', 'VOIDED') AND "postedAt" IS NULL) OR
               ("status" = 'POSTED' AND "postedAt" IS NOT NULL))
);

CREATE TABLE "SupplierReceiptItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierReceiptId" TEXT NOT NULL,
    "supplierPurchaseOrderId" TEXT NOT NULL,
    "supplierPurchaseOrderItemId" TEXT NOT NULL,
    "expectedQuantity" INTEGER NOT NULL,
    "receivedQuantity" INTEGER NOT NULL,
    "acceptedQuantity" INTEGER NOT NULL,
    "rejectedQuantity" INTEGER NOT NULL,
    "conditionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupplierReceiptItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierReceiptItem_receipt_item_key"
        UNIQUE ("supplierReceiptId", "supplierPurchaseOrderItemId"),
    CONSTRAINT "SupplierReceiptItem_id_org_receipt_po_key"
        UNIQUE ("id", "organizationId", "supplierReceiptId", "supplierPurchaseOrderId"),
    CONSTRAINT "SupplierReceiptItem_expectedQuantity_check" CHECK ("expectedQuantity" > 0),
    CONSTRAINT "SupplierReceiptItem_receivedQuantity_check"
        CHECK ("receivedQuantity" >= 0 AND "receivedQuantity" <= "expectedQuantity"),
    CONSTRAINT "SupplierReceiptItem_acceptedQuantity_check" CHECK ("acceptedQuantity" >= 0),
    CONSTRAINT "SupplierReceiptItem_rejectedQuantity_check" CHECK ("rejectedQuantity" >= 0),
    CONSTRAINT "SupplierReceiptItem_quantity_balance_check"
        CHECK ("acceptedQuantity" + "rejectedQuantity" = "receivedQuantity"),
    CONSTRAINT "SupplierReceiptItem_conditionNote_check"
        CHECK ("conditionNote" IS NULL OR length(btrim("conditionNote")) > 0)
);

CREATE TABLE "SupplierDiscrepancy" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierReceiptId" TEXT NOT NULL,
    "supplierPurchaseOrderId" TEXT NOT NULL,
    "supplierReceiptItemId" TEXT NOT NULL,
    "kind" "SupplierDiscrepancyKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "status" "SupplierDiscrepancyStatus" NOT NULL DEFAULT 'OPEN',
    "resolutionNote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupplierDiscrepancy_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierDiscrepancy_receipt_item_kind_key"
        UNIQUE ("supplierReceiptItemId", "kind"),
    CONSTRAINT "SupplierDiscrepancy_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "SupplierDiscrepancy_description_check" CHECK (length(btrim("description")) > 0),
    CONSTRAINT "SupplierDiscrepancy_resolution_check"
        CHECK (("status" = 'OPEN' AND "resolutionNote" IS NULL AND "resolvedAt" IS NULL) OR
               ("status" IN ('RESOLVED', 'WAIVED') AND "resolutionNote" IS NOT NULL AND
                length(btrim("resolutionNote")) > 0 AND "resolvedAt" IS NOT NULL))
);

CREATE TABLE "SupplierPurchaseOrderEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierPurchaseOrderId" TEXT NOT NULL,
    "supplierReceiptId" TEXT,
    "eventType" "SupplierPurchaseOrderEventType" NOT NULL,
    "fromStatus" "SupplierPurchaseOrderStatus",
    "toStatus" "SupplierPurchaseOrderStatus",
    "actorReference" TEXT,
    "reason" TEXT,
    "correlationId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}'::JSONB,
    "occurredAt" TIMESTAMP(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "SupplierPurchaseOrderEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierPurchaseOrderEvent_actorReference_check"
        CHECK ("actorReference" IS NULL OR length(btrim("actorReference")) > 0),
    CONSTRAINT "SupplierPurchaseOrderEvent_reason_check"
        CHECK ("reason" IS NULL OR length(btrim("reason")) > 0),
    CONSTRAINT "SupplierPurchaseOrderEvent_correlationId_check"
        CHECK ("correlationId" IS NULL OR length(btrim("correlationId")) > 0)
);

ALTER TABLE "SupplierReceipt"
    ADD CONSTRAINT "SupplierReceipt_organization_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierReceipt"
    ADD CONSTRAINT "SupplierReceipt_purchaseOrder_fkey"
    FOREIGN KEY ("supplierPurchaseOrderId", "organizationId")
    REFERENCES "SupplierPurchaseOrder"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierReceiptItem"
    ADD CONSTRAINT "SupplierReceiptItem_receipt_fkey"
    FOREIGN KEY ("supplierReceiptId", "organizationId", "supplierPurchaseOrderId")
    REFERENCES "SupplierReceipt"("id", "organizationId", "supplierPurchaseOrderId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierReceiptItem"
    ADD CONSTRAINT "SupplierReceiptItem_purchaseOrderItem_fkey"
    FOREIGN KEY ("supplierPurchaseOrderItemId", "organizationId", "supplierPurchaseOrderId")
    REFERENCES "SupplierPurchaseOrderItem"("id", "organizationId", "supplierPurchaseOrderId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierDiscrepancy"
    ADD CONSTRAINT "SupplierDiscrepancy_receiptItem_fkey"
    FOREIGN KEY ("supplierReceiptItemId", "organizationId", "supplierReceiptId", "supplierPurchaseOrderId")
    REFERENCES "SupplierReceiptItem"("id", "organizationId", "supplierReceiptId", "supplierPurchaseOrderId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierPurchaseOrderEvent"
    ADD CONSTRAINT "SupplierPurchaseOrderEvent_organization_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPurchaseOrderEvent"
    ADD CONSTRAINT "SupplierPurchaseOrderEvent_purchaseOrder_fkey"
    FOREIGN KEY ("supplierPurchaseOrderId", "organizationId")
    REFERENCES "SupplierPurchaseOrder"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPurchaseOrderEvent"
    ADD CONSTRAINT "SupplierPurchaseOrderEvent_receipt_fkey"
    FOREIGN KEY ("supplierReceiptId", "organizationId", "supplierPurchaseOrderId")
    REFERENCES "SupplierReceipt"("id", "organizationId", "supplierPurchaseOrderId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "SupplierReceipt_org_po_status_receivedAt_idx"
    ON "SupplierReceipt"("organizationId", "supplierPurchaseOrderId", "status", "receivedAt");
CREATE INDEX "SupplierReceiptItem_org_poItem_idx"
    ON "SupplierReceiptItem"("organizationId", "supplierPurchaseOrderItemId");
CREATE INDEX "SupplierDiscrepancy_org_status_createdAt_idx"
    ON "SupplierDiscrepancy"("organizationId", "status", "createdAt");
CREATE INDEX "SupplierPurchaseOrderEvent_org_po_occurredAt_idx"
    ON "SupplierPurchaseOrderEvent"("organizationId", "supplierPurchaseOrderId", "occurredAt");
CREATE INDEX "SupplierPurchaseOrderEvent_org_receipt_idx"
    ON "SupplierPurchaseOrderEvent"("organizationId", "supplierReceiptId");
CREATE UNIQUE INDEX "SupplierPurchaseOrderEvent_receipt_created_key"
    ON "SupplierPurchaseOrderEvent"("supplierReceiptId")
    WHERE "supplierReceiptId" IS NOT NULL AND "eventType" = 'RECEIPT_CREATED';
CREATE UNIQUE INDEX "SupplierPurchaseOrderEvent_receipt_posted_key"
    ON "SupplierPurchaseOrderEvent"("supplierReceiptId")
    WHERE "supplierReceiptId" IS NOT NULL AND "eventType" = 'RECEIPT_POSTED';
CREATE UNIQUE INDEX "SupplierPurchaseOrderEvent_receipt_voided_key"
    ON "SupplierPurchaseOrderEvent"("supplierReceiptId")
    WHERE "supplierReceiptId" IS NOT NULL AND "eventType" = 'RECEIPT_VOIDED';
CREATE UNIQUE INDEX "SupplierPurchaseOrderEvent_discrepancy_recorded_key"
    ON "SupplierPurchaseOrderEvent" ( ("metadata"->>'discrepancyId') )
    WHERE "eventType" = 'DISCREPANCY_RECORDED';
CREATE UNIQUE INDEX "SupplierDiscrepancy_receiptItem_shortage_key"
    ON "SupplierDiscrepancy"("supplierReceiptItemId")
    WHERE "kind" = 'SHORTAGE';

-- New purchase-order status transitions and supplier references remain audited.
CREATE OR REPLACE FUNCTION "guard_supplier_purchase_order_update"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_posting BOOLEAN := COALESCE(current_setting('buyer_cabinet.receipt_posting', true), 'false') = 'true';
BEGIN
    IF ROW(NEW."organizationId", NEW."procurementRequestId", NEW."requestOrderId",
           NEW."supplierId", NEW."supplierOrganizationId", NEW."orderNumber", NEW."currency",
           NEW."supplierName", NEW."supplierInn", NEW."supplierKpp", NEW."supplierAddress",
           NEW."supplierEmail", NEW."supplierPhone", NEW."totalKopecks", NEW."createdAt")
       IS DISTINCT FROM
       ROW(OLD."organizationId", OLD."procurementRequestId", OLD."requestOrderId",
           OLD."supplierId", OLD."supplierOrganizationId", OLD."orderNumber", OLD."currency",
           OLD."supplierName", OLD."supplierInn", OLD."supplierKpp", OLD."supplierAddress",
           OLD."supplierEmail", OLD."supplierPhone", OLD."totalKopecks", OLD."createdAt") THEN
        RAISE EXCEPTION 'Supplier purchase order identity and commercial snapshots are immutable.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."supplierReference" IS DISTINCT FROM OLD."supplierReference" THEN
        IF OLD."supplierReference" IS NOT NULL OR NEW."supplierReference" IS NULL OR
           length(btrim(NEW."supplierReference")) = 0 OR
           OLD."status" NOT IN ('ISSUED', 'ACKNOWLEDGED', 'PARTIALLY_FULFILLED', 'FULFILLED') OR
           NEW."status" = 'CANCELLED' THEN
            RAISE EXCEPTION 'A supplier reference can be recorded once after the purchase order is issued.'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    IF NEW."status" <> OLD."status" THEN
        IF NEW."status" = 'CANCELLED' AND
           NULLIF(current_setting('buyer_cabinet.event_reason', true), '') IS NULL THEN
            RAISE EXCEPTION 'A cancellation reason is required.'
                USING ERRCODE = '23514';
        END IF;

        IF NOT (
            (OLD."status" = 'DRAFT' AND NEW."status" IN ('ISSUED', 'CANCELLED')) OR
            (OLD."status" = 'ISSUED' AND NEW."status" IN ('ACKNOWLEDGED', 'CANCELLED')) OR
            (OLD."status" = 'ACKNOWLEDGED' AND NEW."status" IN ('PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED')) OR
            (OLD."status" = 'PARTIALLY_FULFILLED' AND NEW."status" IN ('FULFILLED', 'CANCELLED'))
        ) THEN
            RAISE EXCEPTION 'Invalid supplier purchase order status transition: % -> %.', OLD."status", NEW."status"
                USING ERRCODE = '23514';
        END IF;

        IF NEW."status" IN ('PARTIALLY_FULFILLED', 'FULFILLED') AND NOT receipt_posting THEN
            RAISE EXCEPTION 'Fulfillment status can only be changed by posting a supplier receipt.'
                USING ERRCODE = '23514';
        END IF;

        IF NEW."status" = 'CANCELLED' AND EXISTS (
            SELECT 1 FROM "SupplierReceipt" receipt
             WHERE receipt."organizationId" = OLD."organizationId"
               AND receipt."supplierPurchaseOrderId" = OLD."id"
               AND receipt."status" = 'DRAFT'
        ) THEN
            RAISE EXCEPTION 'Draft supplier receipts must be posted or removed before the purchase order can be cancelled.'
                USING ERRCODE = '23514';
        END IF;

        IF NEW."status" = 'PARTIALLY_FULFILLED' THEN
            IF NOT EXISTS (
                SELECT 1
                  FROM "SupplierPurchaseOrderItem" po_item
                 WHERE po_item."organizationId" = OLD."organizationId"
                   AND po_item."supplierPurchaseOrderId" = OLD."id"
                   AND COALESCE((
                       SELECT SUM(receipt_item."receivedQuantity")::BIGINT
                         FROM "SupplierReceiptItem" receipt_item
                         JOIN "SupplierReceipt" receipt
                           ON receipt."id" = receipt_item."supplierReceiptId"
                          AND receipt."organizationId" = receipt_item."organizationId"
                        WHERE receipt_item."supplierPurchaseOrderItemId" = po_item."id"
                          AND receipt_item."organizationId" = po_item."organizationId"
                          AND receipt."status" = 'POSTED'
                   ), 0) > 0
            ) OR NOT EXISTS (
                SELECT 1
                  FROM "SupplierPurchaseOrderItem" po_item
                 WHERE po_item."organizationId" = OLD."organizationId"
                   AND po_item."supplierPurchaseOrderId" = OLD."id"
                   AND COALESCE((
                       SELECT SUM(receipt_item."receivedQuantity")::BIGINT
                         FROM "SupplierReceiptItem" receipt_item
                         JOIN "SupplierReceipt" receipt
                           ON receipt."id" = receipt_item."supplierReceiptId"
                          AND receipt."organizationId" = receipt_item."organizationId"
                        WHERE receipt_item."supplierPurchaseOrderItemId" = po_item."id"
                          AND receipt_item."organizationId" = po_item."organizationId"
                          AND receipt."status" = 'POSTED'
                   ), 0) < po_item."quantity"::BIGINT
            ) THEN
                RAISE EXCEPTION 'PARTIALLY_FULFILLED requires at least one received unit and at least one outstanding unit.'
                    USING ERRCODE = '23514';
            END IF;
        ELSIF NEW."status" = 'FULFILLED' THEN
            IF EXISTS (
                SELECT 1 FROM "SupplierReceipt" receipt
                 WHERE receipt."organizationId" = OLD."organizationId"
                   AND receipt."supplierPurchaseOrderId" = OLD."id"
                   AND receipt."status" = 'DRAFT'
            ) THEN
                RAISE EXCEPTION 'Draft supplier receipts must be voided before the purchase order can be fulfilled.'
                    USING ERRCODE = '23514';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM "SupplierPurchaseOrderItem" po_item
                 WHERE po_item."organizationId" = OLD."organizationId"
                   AND po_item."supplierPurchaseOrderId" = OLD."id"
            ) OR EXISTS (
                SELECT 1
                  FROM "SupplierPurchaseOrderItem" po_item
                 WHERE po_item."organizationId" = OLD."organizationId"
                   AND po_item."supplierPurchaseOrderId" = OLD."id"
                   AND COALESCE((
                       SELECT SUM(receipt_item."receivedQuantity")::BIGINT
                         FROM "SupplierReceiptItem" receipt_item
                         JOIN "SupplierReceipt" receipt
                           ON receipt."id" = receipt_item."supplierReceiptId"
                          AND receipt."organizationId" = receipt_item."organizationId"
                        WHERE receipt_item."supplierPurchaseOrderItemId" = po_item."id"
                          AND receipt_item."organizationId" = po_item."organizationId"
                          AND receipt."status" = 'POSTED'
                   ), 0) <> po_item."quantity"::BIGINT
            ) THEN
                RAISE EXCEPTION 'FULFILLED requires every purchase-order item to be fully received.'
                    USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE FUNCTION "write_supplier_purchase_order_event"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    actor_reference TEXT := NULLIF(current_setting('buyer_cabinet.actor_reference', true), '');
    event_reason TEXT := NULLIF(current_setting('buyer_cabinet.event_reason', true), '');
    correlation_id TEXT := NULLIF(current_setting('buyer_cabinet.correlation_id', true), '');
    status_event_type "SupplierPurchaseOrderEventType";
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO "SupplierPurchaseOrderEvent" (
            "id", "organizationId", "supplierPurchaseOrderId", "eventType", "toStatus",
            "actorReference", "reason", "correlationId", "metadata"
        ) VALUES (
            gen_random_uuid()::TEXT, NEW."organizationId", NEW."id", 'CREATED', NEW."status",
            actor_reference, event_reason, correlation_id, '{}'::JSONB
        );
        RETURN NEW;
    END IF;

    IF NEW."status" IS DISTINCT FROM OLD."status" THEN
        status_event_type := CASE NEW."status"
            WHEN 'ISSUED' THEN 'ISSUED'::"SupplierPurchaseOrderEventType"
            WHEN 'ACKNOWLEDGED' THEN 'ACKNOWLEDGED'::"SupplierPurchaseOrderEventType"
            WHEN 'PARTIALLY_FULFILLED' THEN 'PARTIALLY_FULFILLED'::"SupplierPurchaseOrderEventType"
            WHEN 'FULFILLED' THEN 'FULFILLED'::"SupplierPurchaseOrderEventType"
            WHEN 'CANCELLED' THEN 'CANCELLED'::"SupplierPurchaseOrderEventType"
            ELSE NULL
        END;

        IF status_event_type IS NOT NULL THEN
            INSERT INTO "SupplierPurchaseOrderEvent" (
                "id", "organizationId", "supplierPurchaseOrderId", "eventType", "fromStatus", "toStatus",
                "actorReference", "reason", "correlationId", "metadata"
            ) VALUES (
                gen_random_uuid()::TEXT, NEW."organizationId", NEW."id", status_event_type,
                OLD."status", NEW."status", actor_reference, event_reason, correlation_id, '{}'::JSONB
            );
        END IF;
    END IF;

    IF NEW."supplierReference" IS DISTINCT FROM OLD."supplierReference" AND NEW."supplierReference" IS NOT NULL THEN
        INSERT INTO "SupplierPurchaseOrderEvent" (
            "id", "organizationId", "supplierPurchaseOrderId", "eventType", "fromStatus", "toStatus",
            "actorReference", "reason", "correlationId", "metadata"
        ) VALUES (
            gen_random_uuid()::TEXT, NEW."organizationId", NEW."id", 'SUPPLIER_REFERENCE_RECORDED',
            NEW."status", NEW."status", actor_reference, event_reason, correlation_id,
            jsonb_build_object('supplierReference', NEW."supplierReference")
        );
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrder_event_insert"
AFTER INSERT ON "SupplierPurchaseOrder"
FOR EACH ROW
EXECUTE FUNCTION "write_supplier_purchase_order_event"();
CREATE TRIGGER "SupplierPurchaseOrder_event_update"
AFTER UPDATE OF "status", "supplierReference" ON "SupplierPurchaseOrder"
FOR EACH ROW
EXECUTE FUNCTION "write_supplier_purchase_order_event"();

CREATE FUNCTION "prevent_supplier_purchase_order_event_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Supplier purchase order events are append-only and cannot be changed or deleted.'
        USING ERRCODE = '23514';
    RETURN OLD;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrderEvent_immutable"
BEFORE UPDATE OR DELETE ON "SupplierPurchaseOrderEvent"
FOR EACH ROW
EXECUTE FUNCTION "prevent_supplier_purchase_order_event_mutation"();

CREATE FUNCTION "validate_supplier_purchase_order_event_insert"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."supplierReceiptId" IS NOT NULL AND NOT EXISTS (
        SELECT 1
          FROM "SupplierReceipt" receipt
         WHERE receipt."id" = NEW."supplierReceiptId"
           AND receipt."organizationId" = NEW."organizationId"
           AND receipt."supplierPurchaseOrderId" = NEW."supplierPurchaseOrderId"
    ) THEN
        RAISE EXCEPTION 'A purchase-order event receipt must belong to the same organization and purchase order.'
            USING ERRCODE = '23503';
    END IF;

    IF NEW."eventType" = 'RECEIPT_CREATED' AND (
        NEW."supplierReceiptId" IS NULL OR
        NOT EXISTS (
            SELECT 1 FROM "SupplierReceipt" receipt
             WHERE receipt."id" = NEW."supplierReceiptId"
               AND receipt."organizationId" = NEW."organizationId"
               AND receipt."supplierPurchaseOrderId" = NEW."supplierPurchaseOrderId"
               AND receipt."status" = 'DRAFT'
        )
    ) THEN
        RAISE EXCEPTION 'A receipt-created event requires a draft receipt for the same purchase order.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."eventType" = 'RECEIPT_POSTED' AND (
        NEW."supplierReceiptId" IS NULL OR
        NOT EXISTS (
            SELECT 1 FROM "SupplierReceipt" receipt
             WHERE receipt."id" = NEW."supplierReceiptId"
               AND receipt."organizationId" = NEW."organizationId"
               AND receipt."supplierPurchaseOrderId" = NEW."supplierPurchaseOrderId"
               AND receipt."status" = 'POSTED'
        )
    ) THEN
        RAISE EXCEPTION 'A receipt-posted event requires a posted receipt for the same purchase order.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."eventType" = 'RECEIPT_VOIDED' AND (
        NEW."supplierReceiptId" IS NULL OR
        NOT EXISTS (
            SELECT 1 FROM "SupplierReceipt" receipt
             WHERE receipt."id" = NEW."supplierReceiptId"
               AND receipt."organizationId" = NEW."organizationId"
               AND receipt."supplierPurchaseOrderId" = NEW."supplierPurchaseOrderId"
               AND receipt."status" = 'VOIDED'
        )
    ) THEN
        RAISE EXCEPTION 'A receipt-voided event requires a voided receipt for the same purchase order.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrderEvent_validate_insert"
BEFORE INSERT ON "SupplierPurchaseOrderEvent"
FOR EACH ROW
EXECUTE FUNCTION "validate_supplier_purchase_order_event_insert"();

CREATE FUNCTION "write_supplier_receipt_created_event"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    purchase_order_status "SupplierPurchaseOrderStatus";
    actor_reference TEXT := NULLIF(current_setting('buyer_cabinet.actor_reference', true), '');
    event_reason TEXT := NULLIF(current_setting('buyer_cabinet.event_reason', true), '');
    correlation_id TEXT := NULLIF(current_setting('buyer_cabinet.correlation_id', true), '');
BEGIN
    SELECT purchase_order."status"
      INTO purchase_order_status
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = NEW."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = NEW."organizationId";

    INSERT INTO "SupplierPurchaseOrderEvent" (
        "id", "organizationId", "supplierPurchaseOrderId", "supplierReceiptId", "eventType",
        "fromStatus", "toStatus", "actorReference", "reason", "correlationId", "metadata"
    ) VALUES (
        gen_random_uuid()::TEXT, NEW."organizationId", NEW."supplierPurchaseOrderId", NEW."id", 'RECEIPT_CREATED',
        purchase_order_status, purchase_order_status, actor_reference, event_reason, correlation_id,
        jsonb_build_object('receiptNumber', NEW."receiptNumber")
    );

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierReceipt_event_insert"
AFTER INSERT ON "SupplierReceipt"
FOR EACH ROW
EXECUTE FUNCTION "write_supplier_receipt_created_event"();

CREATE FUNCTION "validate_supplier_receipt_insert"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    purchase_order_status "SupplierPurchaseOrderStatus";
BEGIN
    IF NEW."status" <> 'DRAFT' OR NEW."postedAt" IS NOT NULL THEN
        RAISE EXCEPTION 'A supplier receipt must be created as a draft and posted only through the receipt-posting function.'
            USING ERRCODE = '23514';
    END IF;

    SELECT purchase_order."status"
      INTO purchase_order_status
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = NEW."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = NEW."organizationId"
     FOR SHARE;

    IF NOT FOUND OR purchase_order_status NOT IN ('ACKNOWLEDGED', 'PARTIALLY_FULFILLED') THEN
        RAISE EXCEPTION 'A receipt can only be created for an acknowledged or partially fulfilled purchase order.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierReceipt_validate_insert"
BEFORE INSERT ON "SupplierReceipt"
FOR EACH ROW
EXECUTE FUNCTION "validate_supplier_receipt_insert"();

CREATE FUNCTION "guard_supplier_receipt_update"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_posting BOOLEAN := COALESCE(current_setting('buyer_cabinet.receipt_posting', true), 'false') = 'true';
BEGIN
    IF ROW(NEW."id", NEW."organizationId", NEW."supplierPurchaseOrderId", NEW."receiptNumber",
           NEW."idempotencyKey", NEW."createdAt")
       IS DISTINCT FROM
       ROW(OLD."id", OLD."organizationId", OLD."supplierPurchaseOrderId", OLD."receiptNumber",
           OLD."idempotencyKey", OLD."createdAt") THEN
        RAISE EXCEPTION 'Supplier receipt identity and idempotency fields are immutable.'
            USING ERRCODE = '23514';
    END IF;

    IF OLD."status" IN ('POSTED', 'VOIDED') THEN
        RAISE EXCEPTION 'Posted or voided supplier receipts are immutable.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
        (OLD."status" = 'DRAFT' AND NEW."status" = 'POSTED' AND receipt_posting AND NEW."postedAt" IS NOT NULL) OR
        (OLD."status" = 'DRAFT' AND NEW."status" = 'VOIDED' AND
         COALESCE(current_setting('buyer_cabinet.receipt_voiding', true), 'false') = 'true' AND NEW."postedAt" IS NULL)
    ) THEN
        RAISE EXCEPTION 'A supplier receipt can only be posted or voided by its database function.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."postedAt" IS DISTINCT FROM OLD."postedAt" AND NOT (
        OLD."status" = 'DRAFT' AND NEW."status" = 'POSTED' AND receipt_posting AND NEW."postedAt" IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'The posted timestamp is controlled by the receipt-posting function.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierReceipt_update_guard"
BEFORE UPDATE ON "SupplierReceipt"
FOR EACH ROW
EXECUTE FUNCTION "guard_supplier_receipt_update"();

CREATE FUNCTION "prevent_posted_supplier_receipt_delete"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Supplier receipts are audit records; void a draft instead of deleting it.'
        USING ERRCODE = '23514';
    RETURN OLD;
END;
$$;

CREATE TRIGGER "SupplierReceipt_delete_guard"
BEFORE DELETE ON "SupplierReceipt"
FOR EACH ROW
EXECUTE FUNCTION "prevent_posted_supplier_receipt_delete"();

CREATE FUNCTION "guard_supplier_receipt_item_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_status "SupplierReceiptStatus";
    receipt_id TEXT;
    organization_id TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND
       ROW(NEW."id", NEW."organizationId", NEW."supplierReceiptId", NEW."supplierPurchaseOrderId",
           NEW."supplierPurchaseOrderItemId", NEW."createdAt")
       IS DISTINCT FROM
       ROW(OLD."id", OLD."organizationId", OLD."supplierReceiptId", OLD."supplierPurchaseOrderId",
           OLD."supplierPurchaseOrderItemId", OLD."createdAt") THEN
        RAISE EXCEPTION 'Receipt-line identity and purchase-order links are immutable.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'DELETE' THEN
        receipt_id := OLD."supplierReceiptId";
        organization_id := OLD."organizationId";
    ELSE
        receipt_id := NEW."supplierReceiptId";
        organization_id := NEW."organizationId";
    END IF;

    SELECT receipt."status"
      INTO receipt_status
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = receipt_id
       AND receipt."organizationId" = organization_id
     FOR UPDATE;

    IF NOT FOUND OR receipt_status <> 'DRAFT' THEN
        RAISE EXCEPTION 'Receipt lines can only be changed while their receipt is a draft.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierReceiptItem_mutation_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "SupplierReceiptItem"
FOR EACH ROW
EXECUTE FUNCTION "guard_supplier_receipt_item_mutation"();

CREATE FUNCTION "guard_supplier_discrepancy_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_status "SupplierReceiptStatus";
    receipt_id TEXT;
    organization_id TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND
       ROW(NEW."id", NEW."organizationId", NEW."supplierReceiptId", NEW."supplierPurchaseOrderId",
           NEW."supplierReceiptItemId", NEW."createdAt")
       IS DISTINCT FROM
       ROW(OLD."id", OLD."organizationId", OLD."supplierReceiptId", OLD."supplierPurchaseOrderId",
           OLD."supplierReceiptItemId", OLD."createdAt") THEN
        RAISE EXCEPTION 'Discrepancy identity and receipt links are immutable.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'DELETE' THEN
        receipt_id := OLD."supplierReceiptId";
        organization_id := OLD."organizationId";
    ELSE
        receipt_id := NEW."supplierReceiptId";
        organization_id := NEW."organizationId";
    END IF;

    SELECT receipt."status"
      INTO receipt_status
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = receipt_id
       AND receipt."organizationId" = organization_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier receipt for the discrepancy was not found.'
            USING ERRCODE = '23503';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF receipt_status <> 'DRAFT' OR NEW."status" <> 'OPEN' OR
           NEW."resolutionNote" IS NOT NULL OR NEW."resolvedAt" IS NOT NULL THEN
            RAISE EXCEPTION 'Discrepancies can only be recorded as open while a receipt is a draft.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        IF receipt_status <> 'DRAFT' THEN
            RAISE EXCEPTION 'Discrepancies on posted receipts are historical records and cannot be deleted.'
                USING ERRCODE = '23514';
        END IF;
        RETURN OLD;
    END IF;

    IF receipt_status = 'VOIDED' THEN
        RAISE EXCEPTION 'Discrepancies on voided receipts are historical records and cannot be changed.'
            USING ERRCODE = '23514';
    END IF;

    IF receipt_status = 'DRAFT' THEN
        IF NEW."status" <> 'OPEN' OR NEW."resolutionNote" IS NOT NULL OR NEW."resolvedAt" IS NOT NULL THEN
            RAISE EXCEPTION 'A discrepancy cannot be resolved before its receipt is posted.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF ROW(NEW."id", NEW."organizationId", NEW."supplierReceiptId", NEW."supplierPurchaseOrderId",
           NEW."supplierReceiptItemId", NEW."kind", NEW."quantity", NEW."description", NEW."createdAt")
       IS DISTINCT FROM
       ROW(OLD."id", OLD."organizationId", OLD."supplierReceiptId", OLD."supplierPurchaseOrderId",
           OLD."supplierReceiptItemId", OLD."kind", OLD."quantity", OLD."description", OLD."createdAt") OR
       OLD."status" <> 'OPEN' OR NEW."status" NOT IN ('RESOLVED', 'WAIVED') OR
       NEW."resolutionNote" IS NULL OR length(btrim(NEW."resolutionNote")) = 0 OR
       NEW."resolvedAt" IS NULL THEN
        RAISE EXCEPTION 'A posted discrepancy may only be resolved or waived once; its reported facts are immutable.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierDiscrepancy_mutation_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "SupplierDiscrepancy"
FOR EACH ROW
EXECUTE FUNCTION "guard_supplier_discrepancy_mutation"();

CREATE FUNCTION "write_supplier_discrepancy_recorded_event"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_record RECORD;
    purchase_order_status "SupplierPurchaseOrderStatus";
    actor_reference TEXT := NULLIF(current_setting('buyer_cabinet.actor_reference', true), '');
    event_reason TEXT := NULLIF(current_setting('buyer_cabinet.event_reason', true), '');
    correlation_id TEXT := NULLIF(current_setting('buyer_cabinet.correlation_id', true), '');
BEGIN
    SELECT receipt."supplierPurchaseOrderId"
      INTO receipt_record
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = NEW."supplierReceiptId"
       AND receipt."organizationId" = NEW."organizationId";

    SELECT purchase_order."status"
      INTO purchase_order_status
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = receipt_record."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = NEW."organizationId";

    INSERT INTO "SupplierPurchaseOrderEvent" (
        "id", "organizationId", "supplierPurchaseOrderId", "supplierReceiptId", "eventType",
        "fromStatus", "toStatus", "actorReference", "reason", "correlationId", "metadata"
    ) VALUES (
        gen_random_uuid()::TEXT, NEW."organizationId", receipt_record."supplierPurchaseOrderId",
        NEW."supplierReceiptId", 'DISCREPANCY_RECORDED', purchase_order_status, purchase_order_status,
        actor_reference, COALESCE(event_reason, NEW."description"), correlation_id,
        jsonb_build_object('discrepancyId', NEW."id", 'kind', NEW."kind"::TEXT,
                           'quantity', NEW."quantity", 'description', NEW."description")
    );

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierDiscrepancy_recorded_event"
AFTER INSERT ON "SupplierDiscrepancy"
FOR EACH ROW
EXECUTE FUNCTION "write_supplier_discrepancy_recorded_event"();

CREATE FUNCTION "write_supplier_discrepancy_resolution_event"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_record RECORD;
    purchase_order_status "SupplierPurchaseOrderStatus";
    actor_reference TEXT := NULLIF(current_setting('buyer_cabinet.actor_reference', true), '');
    event_reason TEXT := NULLIF(current_setting('buyer_cabinet.event_reason', true), '');
    correlation_id TEXT := NULLIF(current_setting('buyer_cabinet.correlation_id', true), '');
BEGIN
    IF NEW."status" IS DISTINCT FROM OLD."status" THEN
        SELECT receipt."supplierPurchaseOrderId"
          INTO receipt_record
          FROM "SupplierReceipt" receipt
         WHERE receipt."id" = NEW."supplierReceiptId"
           AND receipt."organizationId" = NEW."organizationId";

        SELECT purchase_order."status"
          INTO purchase_order_status
          FROM "SupplierPurchaseOrder" purchase_order
         WHERE purchase_order."id" = receipt_record."supplierPurchaseOrderId"
           AND purchase_order."organizationId" = NEW."organizationId";

        INSERT INTO "SupplierPurchaseOrderEvent" (
            "id", "organizationId", "supplierPurchaseOrderId", "supplierReceiptId", "eventType",
            "fromStatus", "toStatus", "actorReference", "reason", "correlationId", "metadata"
        ) VALUES (
            gen_random_uuid()::TEXT, NEW."organizationId", receipt_record."supplierPurchaseOrderId",
            NEW."supplierReceiptId", 'DISCREPANCY_RESOLVED', purchase_order_status, purchase_order_status,
            actor_reference, COALESCE(event_reason, NEW."resolutionNote"), correlation_id,
            jsonb_build_object('discrepancyId', NEW."id", 'kind', NEW."kind"::TEXT,
                               'quantity', NEW."quantity", 'status', NEW."status"::TEXT)
        );
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierDiscrepancy_resolution_event"
AFTER UPDATE OF "status" ON "SupplierDiscrepancy"
FOR EACH ROW
EXECUTE FUNCTION "write_supplier_discrepancy_resolution_event"();

-- Backfill one baseline event for any pre-existing purchase orders. Historical
-- transitions before this migration cannot be reconstructed from updatedAt.
INSERT INTO "SupplierPurchaseOrderEvent" (
    "id", "organizationId", "supplierPurchaseOrderId", "eventType", "toStatus", "metadata"
)
SELECT gen_random_uuid()::TEXT, purchase_order."organizationId", purchase_order."id",
       'CREATED', purchase_order."status",
       jsonb_build_object('baseline', true, 'historyBeforeMigrationAvailable', false)
  FROM "SupplierPurchaseOrder" purchase_order;

CREATE FUNCTION "transition_supplier_purchase_order"(
    p_organization_id TEXT,
    p_purchase_order_id TEXT,
    p_to_status "SupplierPurchaseOrderStatus",
    p_actor_reference TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL,
    p_correlation_id TEXT DEFAULT NULL
)
RETURNS TABLE (
    "purchaseOrderId" TEXT,
    "orderNumber" TEXT,
    "status" "SupplierPurchaseOrderStatus"
)
LANGUAGE plpgsql
AS $$
DECLARE
    current_status "SupplierPurchaseOrderStatus";
BEGIN
    SELECT purchase_order."status"
      INTO current_status
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = p_purchase_order_id
       AND purchase_order."organizationId" = p_organization_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier purchase order was not found in the supplied organization.'
            USING ERRCODE = '23503';
    END IF;

    IF p_to_status = current_status THEN
        RETURN QUERY
        SELECT purchase_order."id", purchase_order."orderNumber", purchase_order."status"
          FROM "SupplierPurchaseOrder" purchase_order
         WHERE purchase_order."id" = p_purchase_order_id
           AND purchase_order."organizationId" = p_organization_id;
        RETURN;
    END IF;

    IF p_to_status IN ('PARTIALLY_FULFILLED', 'FULFILLED') THEN
        RAISE EXCEPTION 'Fulfillment status is derived by posting a supplier receipt.'
            USING ERRCODE = '23514';
    END IF;

    IF p_to_status = 'CANCELLED' AND (p_reason IS NULL OR length(btrim(p_reason)) = 0) THEN
        RAISE EXCEPTION 'A cancellation reason is required.'
            USING ERRCODE = '23514';
    END IF;

    PERFORM set_config('buyer_cabinet.actor_reference', COALESCE(p_actor_reference, ''), true);
    PERFORM set_config('buyer_cabinet.event_reason', COALESCE(p_reason, ''), true);
    PERFORM set_config('buyer_cabinet.correlation_id', COALESCE(p_correlation_id, ''), true);

    UPDATE "SupplierPurchaseOrder" purchase_order
       SET "status" = p_to_status,
           "updatedAt" = CURRENT_TIMESTAMP
     WHERE purchase_order."id" = p_purchase_order_id
       AND purchase_order."organizationId" = p_organization_id;

    PERFORM set_config('buyer_cabinet.actor_reference', '', true);
    PERFORM set_config('buyer_cabinet.event_reason', '', true);
    PERFORM set_config('buyer_cabinet.correlation_id', '', true);

    RETURN QUERY
    SELECT purchase_order."id", purchase_order."orderNumber", purchase_order."status"
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = p_purchase_order_id
       AND purchase_order."organizationId" = p_organization_id;
END;
$$;

CREATE FUNCTION "create_supplier_receipt"(
    p_organization_id TEXT,
    p_purchase_order_id TEXT,
    p_idempotency_key TEXT,
    p_supplier_document_number TEXT DEFAULT NULL,
    p_received_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    p_note TEXT DEFAULT NULL,
    p_actor_reference TEXT DEFAULT NULL,
    p_correlation_id TEXT DEFAULT NULL
)
RETURNS TABLE (
    "receiptId" TEXT,
    "receiptNumber" TEXT,
    "receiptStatus" "SupplierReceiptStatus",
    "created" BOOLEAN
)
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_record RECORD;
BEGIN
    IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) = 0 THEN
        RAISE EXCEPTION 'A non-empty organization-scoped receipt idempotency key is required.'
            USING ERRCODE = '23514';
    END IF;

    IF p_received_at IS NULL THEN
        RAISE EXCEPTION 'A supplier receipt received timestamp is required.'
            USING ERRCODE = '23514';
    END IF;

    -- Fast replay path also works after the purchase order has advanced or closed.
    SELECT receipt.*
      INTO receipt_record
      FROM "SupplierReceipt" receipt
     WHERE receipt."organizationId" = p_organization_id
       AND receipt."idempotencyKey" = p_idempotency_key
     FOR UPDATE;

    IF FOUND THEN
        IF receipt_record."supplierPurchaseOrderId" <> p_purchase_order_id THEN
            RAISE EXCEPTION 'The idempotency key is already associated with another purchase order.'
                USING ERRCODE = '23505';
        END IF;

        RETURN QUERY SELECT receipt_record."id", receipt_record."receiptNumber", receipt_record."status", FALSE;
        RETURN;
    END IF;

    PERFORM set_config('buyer_cabinet.actor_reference', COALESCE(p_actor_reference, ''), true);
    PERFORM set_config('buyer_cabinet.event_reason', '', true);
    PERFORM set_config('buyer_cabinet.correlation_id', COALESCE(p_correlation_id, ''), true);

    INSERT INTO "SupplierReceipt" (
        "id", "organizationId", "supplierPurchaseOrderId", "idempotencyKey",
        "supplierDocumentNumber", "receivedAt", "note", "updatedAt"
    ) VALUES (
        gen_random_uuid()::TEXT, p_organization_id, p_purchase_order_id, p_idempotency_key,
        p_supplier_document_number, p_received_at, p_note, CURRENT_TIMESTAMP
    )
    ON CONFLICT ("organizationId", "idempotencyKey") DO NOTHING
    RETURNING * INTO receipt_record;

    IF FOUND THEN
        PERFORM set_config('buyer_cabinet.actor_reference', '', true);
        PERFORM set_config('buyer_cabinet.event_reason', '', true);
        PERFORM set_config('buyer_cabinet.correlation_id', '', true);
        RETURN QUERY SELECT receipt_record."id", receipt_record."receiptNumber", receipt_record."status", TRUE;
        RETURN;
    END IF;

    -- A concurrent request with the same key won the unique-index race.
    SELECT receipt.*
      INTO receipt_record
      FROM "SupplierReceipt" receipt
     WHERE receipt."organizationId" = p_organization_id
       AND receipt."idempotencyKey" = p_idempotency_key
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Receipt idempotency replay could not be resolved.'
            USING ERRCODE = '23505';
    END IF;

    IF receipt_record."supplierPurchaseOrderId" <> p_purchase_order_id THEN
        RAISE EXCEPTION 'The idempotency key is already associated with another purchase order.'
            USING ERRCODE = '23505';
    END IF;

    PERFORM set_config('buyer_cabinet.actor_reference', '', true);
    PERFORM set_config('buyer_cabinet.event_reason', '', true);
    PERFORM set_config('buyer_cabinet.correlation_id', '', true);

    RETURN QUERY SELECT receipt_record."id", receipt_record."receiptNumber", receipt_record."status", FALSE;
END;
$$;

CREATE FUNCTION "post_supplier_receipt"(
    p_organization_id TEXT,
    p_receipt_id TEXT,
    p_actor_reference TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL,
    p_correlation_id TEXT DEFAULT NULL
)
RETURNS TABLE (
    "receiptId" TEXT,
    "receiptNumber" TEXT,
    "receiptStatus" "SupplierReceiptStatus",
    "purchaseOrderStatus" "SupplierPurchaseOrderStatus"
)
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_record RECORD;
    purchase_order_status "SupplierPurchaseOrderStatus";
    next_purchase_order_status "SupplierPurchaseOrderStatus";
    receipt_item_count BIGINT;
BEGIN
    -- Read the parent ID first, then lock PO before receipt. Competing receipts
    -- for one PO therefore serialize on the same parent row.
    SELECT receipt."supplierPurchaseOrderId"
      INTO receipt_record
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier receipt was not found in the supplied organization.'
            USING ERRCODE = '23503';
    END IF;

    SELECT purchase_order."status"
      INTO purchase_order_status
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = receipt_record."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = p_organization_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier purchase order for the receipt was not found.'
            USING ERRCODE = '23503';
    END IF;

    SELECT receipt.*
      INTO receipt_record
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id
     FOR UPDATE;

    IF receipt_record."status" = 'POSTED' THEN
        RETURN QUERY
        SELECT receipt_record."id", receipt_record."receiptNumber", receipt_record."status", purchase_order."status"
          FROM "SupplierPurchaseOrder" purchase_order
         WHERE purchase_order."id" = receipt_record."supplierPurchaseOrderId"
           AND purchase_order."organizationId" = p_organization_id;
        RETURN;
    END IF;

    IF receipt_record."status" <> 'DRAFT' THEN
        RAISE EXCEPTION 'Only a draft supplier receipt can be posted.'
            USING ERRCODE = '23514';
    END IF;

    IF purchase_order_status NOT IN ('ACKNOWLEDGED', 'PARTIALLY_FULFILLED') THEN
        RAISE EXCEPTION 'A supplier receipt can only be posted for an acknowledged or partially fulfilled purchase order.'
            USING ERRCODE = '23514';
    END IF;

    SELECT COUNT(*)
      INTO receipt_item_count
      FROM "SupplierReceiptItem" receipt_item
     WHERE receipt_item."supplierReceiptId" = p_receipt_id
       AND receipt_item."organizationId" = p_organization_id
       AND receipt_item."supplierPurchaseOrderId" = receipt_record."supplierPurchaseOrderId";

    IF receipt_item_count = 0 THEN
        RAISE EXCEPTION 'A supplier receipt without lines cannot be posted.'
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM "SupplierReceiptItem" receipt_item
          JOIN "SupplierPurchaseOrderItem" po_item
            ON po_item."id" = receipt_item."supplierPurchaseOrderItemId"
           AND po_item."organizationId" = receipt_item."organizationId"
           AND po_item."supplierPurchaseOrderId" = receipt_item."supplierPurchaseOrderId"
         WHERE receipt_item."supplierReceiptId" = p_receipt_id
           AND receipt_item."organizationId" = p_organization_id
           AND receipt_item."supplierPurchaseOrderId" = receipt_record."supplierPurchaseOrderId"
           AND receipt_item."expectedQuantity"::BIGINT >
               po_item."quantity"::BIGINT - COALESCE((
                   SELECT SUM(previous_item."receivedQuantity")::BIGINT
                     FROM "SupplierReceiptItem" previous_item
                     JOIN "SupplierReceipt" previous_receipt
                       ON previous_receipt."id" = previous_item."supplierReceiptId"
                      AND previous_receipt."organizationId" = previous_item."organizationId"
                    WHERE previous_item."supplierPurchaseOrderItemId" = po_item."id"
                      AND previous_item."organizationId" = po_item."organizationId"
                      AND previous_receipt."status" = 'POSTED'
               ), 0)
    ) THEN
        RAISE EXCEPTION 'The expected quantity on a receipt exceeds the outstanding purchase-order quantity.'
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM "SupplierReceiptItem" receipt_item
         WHERE receipt_item."supplierReceiptId" = p_receipt_id
           AND receipt_item."organizationId" = p_organization_id
           AND (
               (receipt_item."expectedQuantity" > receipt_item."receivedQuantity" AND (
                   (SELECT COUNT(*) FROM "SupplierDiscrepancy" discrepancy
                     WHERE discrepancy."supplierReceiptItemId" = receipt_item."id"
                       AND discrepancy."organizationId" = receipt_item."organizationId"
                       AND discrepancy."kind" = 'SHORTAGE') <> 1 OR
                   (SELECT COALESCE(SUM(discrepancy."quantity"), 0) FROM "SupplierDiscrepancy" discrepancy
                     WHERE discrepancy."supplierReceiptItemId" = receipt_item."id"
                       AND discrepancy."organizationId" = receipt_item."organizationId"
                       AND discrepancy."kind" = 'SHORTAGE') <>
                       receipt_item."expectedQuantity" - receipt_item."receivedQuantity"
               )) OR
               (receipt_item."expectedQuantity" = receipt_item."receivedQuantity" AND EXISTS (
                   SELECT 1 FROM "SupplierDiscrepancy" discrepancy
                    WHERE discrepancy."supplierReceiptItemId" = receipt_item."id"
                      AND discrepancy."organizationId" = receipt_item."organizationId"
                      AND discrepancy."kind" = 'SHORTAGE'
               )) OR
               EXISTS (
                   SELECT 1 FROM "SupplierDiscrepancy" discrepancy
                    WHERE discrepancy."supplierReceiptItemId" = receipt_item."id"
                      AND discrepancy."organizationId" = receipt_item."organizationId"
                      AND discrepancy."kind" = 'DAMAGE'
                      AND discrepancy."quantity" > receipt_item."rejectedQuantity"
               ) OR
               EXISTS (
                   SELECT 1 FROM "SupplierDiscrepancy" discrepancy
                    WHERE discrepancy."supplierReceiptItemId" = receipt_item."id"
                      AND discrepancy."organizationId" = receipt_item."organizationId"
                      AND discrepancy."kind" IN ('QUALITY', 'WRONG_ITEM', 'OTHER')
                      AND discrepancy."quantity" > receipt_item."receivedQuantity"
               )
           )
    ) THEN
        RAISE EXCEPTION 'Receipt discrepancies do not reconcile with expected, received and rejected quantities.'
            USING ERRCODE = '23514';
    END IF;

    PERFORM set_config('buyer_cabinet.receipt_posting', 'true', true);
    PERFORM set_config('buyer_cabinet.actor_reference', COALESCE(p_actor_reference, ''), true);
    PERFORM set_config('buyer_cabinet.event_reason', COALESCE(p_reason, ''), true);
    PERFORM set_config('buyer_cabinet.correlation_id', COALESCE(p_correlation_id, ''), true);

    UPDATE "SupplierReceipt" receipt
       SET "status" = 'POSTED',
           "postedAt" = CURRENT_TIMESTAMP,
           "updatedAt" = CURRENT_TIMESTAMP
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id;

    INSERT INTO "SupplierPurchaseOrderEvent" (
        "id", "organizationId", "supplierPurchaseOrderId", "supplierReceiptId", "eventType",
        "fromStatus", "toStatus", "actorReference", "reason", "correlationId", "metadata"
    ) VALUES (
        gen_random_uuid()::TEXT, p_organization_id, receipt_record."supplierPurchaseOrderId", p_receipt_id,
        'RECEIPT_POSTED', purchase_order_status, purchase_order_status,
        NULLIF(COALESCE(p_actor_reference, ''), ''), NULLIF(COALESCE(p_reason, ''), ''),
        NULLIF(COALESCE(p_correlation_id, ''), ''),
        jsonb_build_object('receiptNumber', receipt_record."receiptNumber")
    );

    IF NOT EXISTS (
        SELECT 1
          FROM "SupplierPurchaseOrderItem" po_item
         WHERE po_item."organizationId" = p_organization_id
           AND po_item."supplierPurchaseOrderId" = receipt_record."supplierPurchaseOrderId"
           AND COALESCE((
               SELECT SUM(receipt_item."receivedQuantity")::BIGINT
                 FROM "SupplierReceiptItem" receipt_item
                 JOIN "SupplierReceipt" receipt
                   ON receipt."id" = receipt_item."supplierReceiptId"
                  AND receipt."organizationId" = receipt_item."organizationId"
                WHERE receipt_item."supplierPurchaseOrderItemId" = po_item."id"
                  AND receipt_item."organizationId" = po_item."organizationId"
                  AND receipt."status" = 'POSTED'
           ), 0) <> po_item."quantity"::BIGINT
    ) THEN
        next_purchase_order_status := 'FULFILLED';
    ELSIF EXISTS (
        SELECT 1
          FROM "SupplierPurchaseOrderItem" po_item
         WHERE po_item."organizationId" = p_organization_id
           AND po_item."supplierPurchaseOrderId" = receipt_record."supplierPurchaseOrderId"
           AND COALESCE((
               SELECT SUM(receipt_item."receivedQuantity")::BIGINT
                 FROM "SupplierReceiptItem" receipt_item
                 JOIN "SupplierReceipt" receipt
                   ON receipt."id" = receipt_item."supplierReceiptId"
                  AND receipt."organizationId" = receipt_item."organizationId"
                WHERE receipt_item."supplierPurchaseOrderItemId" = po_item."id"
                  AND receipt_item."organizationId" = po_item."organizationId"
                  AND receipt."status" = 'POSTED'
           ), 0) > 0
    ) THEN
        next_purchase_order_status := 'PARTIALLY_FULFILLED';
    ELSE
        next_purchase_order_status := purchase_order_status;
    END IF;

    IF next_purchase_order_status <> purchase_order_status THEN
        UPDATE "SupplierPurchaseOrder" purchase_order
           SET "status" = next_purchase_order_status,
               "updatedAt" = CURRENT_TIMESTAMP
         WHERE purchase_order."id" = receipt_record."supplierPurchaseOrderId"
           AND purchase_order."organizationId" = p_organization_id;
    END IF;

    PERFORM set_config('buyer_cabinet.receipt_posting', 'false', true);
    PERFORM set_config('buyer_cabinet.actor_reference', '', true);
    PERFORM set_config('buyer_cabinet.event_reason', '', true);
    PERFORM set_config('buyer_cabinet.correlation_id', '', true);

    RETURN QUERY
    SELECT receipt."id", receipt."receiptNumber", receipt."status", purchase_order."status"
      FROM "SupplierReceipt" receipt
      JOIN "SupplierPurchaseOrder" purchase_order
        ON purchase_order."id" = receipt."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = receipt."organizationId"
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id;
END;
$$;


CREATE FUNCTION "void_supplier_receipt"(
    p_organization_id TEXT,
    p_receipt_id TEXT,
    p_actor_reference TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL,
    p_correlation_id TEXT DEFAULT NULL
)
RETURNS TABLE (
    "receiptId" TEXT,
    "receiptNumber" TEXT,
    "receiptStatus" "SupplierReceiptStatus"
)
LANGUAGE plpgsql
AS $$
DECLARE
    receipt_record RECORD;
BEGIN
    IF p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
        RAISE EXCEPTION 'A reason is required to void a supplier receipt.'
            USING ERRCODE = '23514';
    END IF;

    SELECT receipt."supplierPurchaseOrderId"
      INTO receipt_record
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier receipt was not found in the supplied organization.'
            USING ERRCODE = '23503';
    END IF;

    -- Keep lock order identical to receipt posting: purchase order, then receipt.
    PERFORM 1
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = receipt_record."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = p_organization_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier purchase order for the receipt was not found.'
            USING ERRCODE = '23503';
    END IF;

    SELECT receipt.*
      INTO receipt_record
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id
     FOR UPDATE;

    IF receipt_record."status" = 'VOIDED' THEN
        RETURN QUERY
        SELECT receipt_record."id", receipt_record."receiptNumber", receipt_record."status";
        RETURN;
    END IF;

    IF receipt_record."status" <> 'DRAFT' THEN
        RAISE EXCEPTION 'Only a draft supplier receipt can be voided.'
            USING ERRCODE = '23514';
    END IF;

    PERFORM set_config('buyer_cabinet.receipt_voiding', 'true', true);
    PERFORM set_config('buyer_cabinet.actor_reference', COALESCE(p_actor_reference, ''), true);
    PERFORM set_config('buyer_cabinet.event_reason', p_reason, true);
    PERFORM set_config('buyer_cabinet.correlation_id', COALESCE(p_correlation_id, ''), true);

    UPDATE "SupplierReceipt" receipt
       SET "status" = 'VOIDED',
           "updatedAt" = CURRENT_TIMESTAMP
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id;

    INSERT INTO "SupplierPurchaseOrderEvent" (
        "id", "organizationId", "supplierPurchaseOrderId", "supplierReceiptId", "eventType",
        "fromStatus", "toStatus", "actorReference", "reason", "correlationId", "metadata"
    )
    SELECT gen_random_uuid()::TEXT, p_organization_id, receipt."supplierPurchaseOrderId", receipt."id",
           'RECEIPT_VOIDED', purchase_order."status", purchase_order."status",
           NULLIF(COALESCE(p_actor_reference, ''), ''), p_reason,
           NULLIF(COALESCE(p_correlation_id, ''), ''),
           jsonb_build_object('receiptNumber', receipt."receiptNumber")
      FROM "SupplierReceipt" receipt
      JOIN "SupplierPurchaseOrder" purchase_order
        ON purchase_order."id" = receipt."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = receipt."organizationId"
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id;

    PERFORM set_config('buyer_cabinet.receipt_voiding', 'false', true);
    PERFORM set_config('buyer_cabinet.actor_reference', '', true);
    PERFORM set_config('buyer_cabinet.event_reason', '', true);
    PERFORM set_config('buyer_cabinet.correlation_id', '', true);

    RETURN QUERY
    SELECT receipt."id", receipt."receiptNumber", receipt."status"
      FROM "SupplierReceipt" receipt
     WHERE receipt."id" = p_receipt_id
       AND receipt."organizationId" = p_organization_id;
END;
$$;

COMMIT;
