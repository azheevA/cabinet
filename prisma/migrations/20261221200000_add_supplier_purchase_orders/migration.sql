-- Persist supplier purchase orders as immutable commercial snapshots.
-- Generation is grouped by supplier, serialized per procurement request and idempotent.
BEGIN;

CREATE TYPE "SupplierPurchaseOrderStatus" AS ENUM (
    'DRAFT',
    'ISSUED',
    'ACKNOWLEDGED',
    'PARTIALLY_FULFILLED',
    'FULFILLED',
    'CANCELLED'
);

CREATE SEQUENCE "SupplierPurchaseOrder_orderNumber_seq" AS BIGINT START WITH 1;

CREATE FUNCTION "generate_supplier_purchase_order_number"()
RETURNS TEXT
LANGUAGE SQL
VOLATILE
AS $$
    SELECT 'PO-' || to_char(CURRENT_DATE, 'YYYYMMDD') || '-' ||
           lpad(nextval('"SupplierPurchaseOrder_orderNumber_seq"'::regclass)::text, 8, '0')
$$;

-- A purchase-order item must reference one allocation only once.
CREATE UNIQUE INDEX "ProcurementAllocation_id_organizationId_key"
    ON "ProcurementAllocation"("id", "organizationId");

CREATE TABLE "SupplierPurchaseOrder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "procurementRequestId" TEXT NOT NULL,
    "requestOrganizationId" TEXT NOT NULL,
    "requestOrderId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierOrganizationId" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL DEFAULT "generate_supplier_purchase_order_number"(),
    "status" "SupplierPurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "supplierInn" TEXT,
    "supplierKpp" TEXT,
    "supplierAddress" TEXT,
    "supplierEmail" TEXT,
    "supplierPhone" TEXT,
    "totalKopecks" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupplierPurchaseOrder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierPurchaseOrder_requestTenant_check"
        CHECK ("requestOrganizationId" = "organizationId"),
    CONSTRAINT "SupplierPurchaseOrder_supplierTenant_check"
        CHECK ("supplierOrganizationId" = "organizationId"),
    CONSTRAINT "SupplierPurchaseOrder_number_check"
        CHECK ("orderNumber" ~ '^PO-[0-9]{8}-[0-9]{8,}$'),
    CONSTRAINT "SupplierPurchaseOrder_currency_check"
        CHECK (length(btrim("currency")) = 3),
    CONSTRAINT "SupplierPurchaseOrder_supplierName_check"
        CHECK (length(btrim("supplierName")) > 0),
    CONSTRAINT "SupplierPurchaseOrder_total_check"
        CHECK ("totalKopecks" >= 0)
);

CREATE TABLE "SupplierPurchaseOrderItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierPurchaseOrderId" TEXT NOT NULL,
    "procurementRequestId" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "allocationOrganizationId" TEXT NOT NULL,
    "procurementRequestItemId" TEXT NOT NULL,
    "requestItemOrganizationId" TEXT NOT NULL,
    "supplierOfferId" TEXT NOT NULL,
    "offerRevisionId" TEXT NOT NULL,
    "offerRevisionOrganizationId" TEXT NOT NULL,
    "sourceOrderItemId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "clientName" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "supplierSku" TEXT,
    "quantity" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPriceKopecks" INTEGER NOT NULL,
    "lineTotalKopecks" BIGINT NOT NULL,
    "shippingEta" TEXT NOT NULL,
    "offerRevisionNumber" INTEGER NOT NULL,
    "offerRevisionCreatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupplierPurchaseOrderItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierPurchaseOrderItem_position_check" CHECK ("position" > 0),
    CONSTRAINT "SupplierPurchaseOrderItem_clientName_check" CHECK (length(btrim("clientName")) > 0),
    CONSTRAINT "SupplierPurchaseOrderItem_productName_check" CHECK (length(btrim("productName")) > 0),
    CONSTRAINT "SupplierPurchaseOrderItem_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "SupplierPurchaseOrderItem_unit_check" CHECK (length(btrim("unit")) > 0),
    CONSTRAINT "SupplierPurchaseOrderItem_price_check" CHECK ("unitPriceKopecks" >= 0),
    CONSTRAINT "SupplierPurchaseOrderItem_lineTotal_check"
        CHECK ("lineTotalKopecks" = "quantity"::BIGINT * "unitPriceKopecks"::BIGINT),
    CONSTRAINT "SupplierPurchaseOrderItem_shippingEta_check" CHECK (length(btrim("shippingEta")) > 0),
    CONSTRAINT "SupplierPurchaseOrderItem_revisionNumber_check" CHECK ("offerRevisionNumber" > 0),
    CONSTRAINT "SupplierPurchaseOrderItem_allocationTenant_check" CHECK ("allocationOrganizationId" = "organizationId"),
    CONSTRAINT "SupplierPurchaseOrderItem_requestItemTenant_check" CHECK ("requestItemOrganizationId" = "organizationId"),
    CONSTRAINT "SupplierPurchaseOrderItem_revisionTenant_check" CHECK ("offerRevisionOrganizationId" = "organizationId")
);

CREATE UNIQUE INDEX "SupplierPurchaseOrder_orderNumber_key"
    ON "SupplierPurchaseOrder"("orderNumber");
CREATE UNIQUE INDEX "SupplierPurchaseOrder_id_org_request_key"
    ON "SupplierPurchaseOrder"("id", "organizationId", "procurementRequestId");
CREATE UNIQUE INDEX "SupplierPurchaseOrder_request_supplier_key"
    ON "SupplierPurchaseOrder"("organizationId", "procurementRequestId", "supplierId");
CREATE INDEX "SupplierPurchaseOrder_organizationId_status_createdAt_idx"
    ON "SupplierPurchaseOrder"("organizationId", "status", "createdAt");
CREATE INDEX "SupplierPurchaseOrder_organizationId_procurementRequestId_idx"
    ON "SupplierPurchaseOrder"("organizationId", "procurementRequestId");

CREATE UNIQUE INDEX "SupplierPurchaseOrderItem_allocation_key"
    ON "SupplierPurchaseOrderItem"("allocationId", "allocationOrganizationId");
CREATE UNIQUE INDEX "SupplierPurchaseOrderItem_id_organizationId_key"
    ON "SupplierPurchaseOrderItem"("id", "organizationId");
CREATE INDEX "SupplierPurchaseOrderItem_organizationId_order_idx"
    ON "SupplierPurchaseOrderItem"("organizationId", "supplierPurchaseOrderId");
CREATE INDEX "SupplierPurchaseOrderItem_organizationId_requestItem_idx"
    ON "SupplierPurchaseOrderItem"("organizationId", "procurementRequestItemId");

ALTER TABLE "SupplierPurchaseOrder"
    ADD CONSTRAINT "SupplierPurchaseOrder_organization_fkey"
    FOREIGN KEY ("organizationId")
    REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPurchaseOrder"
    ADD CONSTRAINT "SupplierPurchaseOrder_request_fkey"
    FOREIGN KEY ("procurementRequestId", "requestOrganizationId", "requestOrderId")
    REFERENCES "ProcurementRequest"("id", "organizationId", "orderId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPurchaseOrder"
    ADD CONSTRAINT "SupplierPurchaseOrder_supplier_fkey"
    FOREIGN KEY ("supplierId", "supplierOrganizationId")
    REFERENCES "Supplier"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierPurchaseOrderItem"
    ADD CONSTRAINT "SupplierPurchaseOrderItem_order_fkey"
    FOREIGN KEY ("supplierPurchaseOrderId", "organizationId", "procurementRequestId")
    REFERENCES "SupplierPurchaseOrder"("id", "organizationId", "procurementRequestId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPurchaseOrderItem"
    ADD CONSTRAINT "SupplierPurchaseOrderItem_allocation_fkey"
    FOREIGN KEY ("allocationId", "allocationOrganizationId")
    REFERENCES "ProcurementAllocation"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPurchaseOrderItem"
    ADD CONSTRAINT "SupplierPurchaseOrderItem_requestItem_fkey"
    FOREIGN KEY ("procurementRequestItemId", "requestItemOrganizationId")
    REFERENCES "ProcurementRequestItem"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierPurchaseOrderItem"
    ADD CONSTRAINT "SupplierPurchaseOrderItem_offerRevision_fkey"
    FOREIGN KEY ("offerRevisionId", "supplierOfferId", "offerRevisionOrganizationId")
    REFERENCES "OfferRevision"("id", "supplierOfferId", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- The supplier and currency details on a purchase order are copied at creation
-- and cannot drift when a supplier profile or source order is edited later.
CREATE FUNCTION "validate_supplier_purchase_order_insert"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    request_status "ProcurementRequestStatus";
    current_currency TEXT;
    current_supplier_name TEXT;
    current_supplier_inn TEXT;
    current_supplier_kpp TEXT;
    current_supplier_address TEXT;
    current_supplier_email TEXT;
    current_supplier_phone TEXT;
BEGIN
    SELECT request."status", source_order."currency"
      INTO request_status, current_currency
      FROM "ProcurementRequest" request
      JOIN "Order" source_order
        ON source_order."id" = request."orderId"
       AND source_order."organizationId" = request."organizationId"
     WHERE request."id" = NEW."procurementRequestId"
       AND request."organizationId" = NEW."organizationId"
       AND request."orderId" = NEW."requestOrderId"
     FOR UPDATE OF request, source_order;

    IF NOT FOUND OR request_status NOT IN ('DRAFT', 'IN_PROGRESS') OR NEW."status" <> 'DRAFT' THEN
        RAISE EXCEPTION 'A supplier purchase order can only be created for an open procurement request.'
            USING ERRCODE = '23514';
    END IF;

    SELECT supplier."name", supplier."inn", supplier."kpp", supplier."address", supplier."email", supplier."phone"
      INTO current_supplier_name, current_supplier_inn, current_supplier_kpp,
           current_supplier_address, current_supplier_email, current_supplier_phone
      FROM "Supplier" supplier
     WHERE supplier."id" = NEW."supplierId"
       AND supplier."organizationId" = NEW."organizationId"
     FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier was not found in the purchase order organization.'
            USING ERRCODE = '23503';
    END IF;

    IF ROW(NEW."currency", NEW."supplierName", NEW."supplierInn", NEW."supplierKpp",
           NEW."supplierAddress", NEW."supplierEmail", NEW."supplierPhone")
       IS DISTINCT FROM
       ROW(current_currency, current_supplier_name, current_supplier_inn, current_supplier_kpp,
           current_supplier_address, current_supplier_email, current_supplier_phone) THEN
        RAISE EXCEPTION 'Purchase order header snapshots must match the source order and supplier at creation.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrder_validate_insert"
BEFORE INSERT ON "SupplierPurchaseOrder"
FOR EACH ROW
EXECUTE FUNCTION "validate_supplier_purchase_order_insert"();

CREATE FUNCTION "guard_supplier_purchase_order_update"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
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

    IF NEW."status" <> OLD."status" AND NOT (
        (OLD."status" = 'DRAFT' AND NEW."status" IN ('ISSUED', 'CANCELLED')) OR
        (OLD."status" = 'ISSUED' AND NEW."status" IN ('ACKNOWLEDGED', 'CANCELLED')) OR
        (OLD."status" = 'ACKNOWLEDGED' AND NEW."status" IN ('PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED')) OR
        (OLD."status" = 'PARTIALLY_FULFILLED' AND NEW."status" IN ('FULFILLED', 'CANCELLED'))
    ) THEN
        RAISE EXCEPTION 'Invalid supplier purchase order status transition: % -> %.', OLD."status", NEW."status"
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrder_update_guard"
BEFORE UPDATE ON "SupplierPurchaseOrder"
FOR EACH ROW
EXECUTE FUNCTION "guard_supplier_purchase_order_update"();

CREATE FUNCTION "prevent_supplier_purchase_order_delete"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Supplier purchase orders are historical records and cannot be deleted.'
        USING ERRCODE = '23514';
    RETURN OLD;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrder_delete_guard"
BEFORE DELETE ON "SupplierPurchaseOrder"
FOR EACH ROW
EXECUTE FUNCTION "prevent_supplier_purchase_order_delete"();

-- Purchase order lines copy the precise allocation and immutable offer revision.
-- The trigger prevents a caller from supplying a different supplier, quantity,
-- item, price or delivery snapshot than the selected allocation actually holds.
CREATE FUNCTION "validate_supplier_purchase_order_item"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    po_status "SupplierPurchaseOrderStatus";
    po_supplier_id TEXT;
    po_request_id TEXT;
    expected_request_id TEXT;
    expected_request_item_id TEXT;
    expected_source_item_id TEXT;
    expected_supplier_id TEXT;
    expected_offer_status "SupplierOfferStatus";
    expected_offer_id TEXT;
    expected_revision_id TEXT;
    expected_quantity INTEGER;
    expected_position INTEGER;
    expected_client_name TEXT;
    expected_unit TEXT;
    expected_product_name TEXT;
    expected_supplier_sku TEXT;
    expected_unit_price INTEGER;
    expected_shipping_eta TEXT;
    expected_revision_number INTEGER;
    expected_revision_created_at TIMESTAMP(3);
    expected_compatibility "OfferCompatibility";
    expected_available_quantity INTEGER;
    expected_minimum_quantity INTEGER;
    expected_validity_days INTEGER;
    expected_request_status "ProcurementRequestStatus";
BEGIN
    SELECT purchase_order."status", purchase_order."supplierId", purchase_order."procurementRequestId"
      INTO po_status, po_supplier_id, po_request_id
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = NEW."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = NEW."organizationId"
     FOR UPDATE;

    IF NOT FOUND OR po_status <> 'DRAFT' THEN
        RAISE EXCEPTION 'Purchase order items can only be added to an existing draft purchase order.'
            USING ERRCODE = '23514';
    END IF;

    SELECT item."procurementRequestId", item."id", item."sourceOrderItemId", offer."supplierId",
           offer."status", allocation."supplierOfferId", allocation."offerRevisionId", allocation."quantity",
           item."position", item."clientName", item."unit", revision."productName",
           revision."supplierSku", revision."unitPriceKopecks", revision."shippingEta",
           revision."revisionNumber", revision."createdAt", revision."compatibility",
           revision."availableQuantity", revision."minOrderQuantity", revision."validityDays",
           request."status"
      INTO expected_request_id, expected_request_item_id, expected_source_item_id, expected_supplier_id,
           expected_offer_status, expected_offer_id, expected_revision_id, expected_quantity, expected_position,
           expected_client_name, expected_unit, expected_product_name, expected_supplier_sku,
           expected_unit_price, expected_shipping_eta, expected_revision_number,
           expected_revision_created_at, expected_compatibility, expected_available_quantity,
           expected_minimum_quantity, expected_validity_days, expected_request_status
      FROM "ProcurementAllocation" allocation
      JOIN "SupplierOffer" offer
        ON offer."id" = allocation."supplierOfferId"
       AND offer."organizationId" = allocation."organizationId"
      JOIN "OfferRevision" revision
        ON revision."id" = allocation."offerRevisionId"
       AND revision."supplierOfferId" = allocation."supplierOfferId"
       AND revision."organizationId" = allocation."organizationId"
      JOIN "ProcurementRequestItem" item
        ON item."id" = allocation."procurementRequestItemId"
       AND item."organizationId" = allocation."organizationId"
      JOIN "ProcurementRequest" request
        ON request."id" = item."procurementRequestId"
       AND request."organizationId" = item."organizationId"
     WHERE allocation."id" = NEW."allocationId"
       AND allocation."organizationId" = NEW."organizationId";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The allocation for this purchase order item was not found.'
            USING ERRCODE = '23503';
    END IF;

    IF expected_request_status NOT IN ('DRAFT', 'IN_PROGRESS') OR po_request_id <> expected_request_id THEN
        RAISE EXCEPTION 'The allocation does not belong to an open purchase order procurement cycle.'
            USING ERRCODE = '23514';
    END IF;

    IF po_supplier_id <> expected_supplier_id OR
       NEW."procurementRequestId" <> expected_request_id OR
       NEW."procurementRequestItemId" <> expected_request_item_id OR
       NEW."supplierOfferId" <> expected_offer_id OR
       NEW."offerRevisionId" <> expected_revision_id OR
       NEW."sourceOrderItemId" <> expected_source_item_id THEN
        RAISE EXCEPTION 'Purchase order item references do not match the selected allocation.'
            USING ERRCODE = '23514';
    END IF;

    IF expected_offer_status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Only an active supplier offer can be converted into a supplier purchase order.'
            USING ERRCODE = '23514';
    END IF;

    IF expected_compatibility <> 'CONFIRMED' THEN
        RAISE EXCEPTION 'An offer requiring compatibility review cannot be converted into a supplier purchase order.'
            USING ERRCODE = '23514';
    END IF;

    IF expected_minimum_quantity IS NOT NULL AND expected_quantity < expected_minimum_quantity THEN
        RAISE EXCEPTION 'The allocated quantity is below the offer minimum at purchase order generation.'
            USING ERRCODE = '23514';
    END IF;
    IF expected_available_quantity IS NOT NULL AND expected_quantity > expected_available_quantity THEN
        RAISE EXCEPTION 'The allocated quantity exceeds available supplier stock at purchase order generation.'
            USING ERRCODE = '23514';
    END IF;
    IF expected_validity_days IS NOT NULL AND
       expected_revision_created_at + make_interval(days => expected_validity_days) < CURRENT_TIMESTAMP THEN
        RAISE EXCEPTION 'The selected offer revision expired before purchase order generation.'
            USING ERRCODE = '23514';
    END IF;

    IF ROW(NEW."quantity", NEW."position", NEW."clientName", NEW."unit", NEW."productName",
           NEW."supplierSku", NEW."unitPriceKopecks", NEW."shippingEta", NEW."offerRevisionNumber",
           NEW."offerRevisionCreatedAt")
       IS DISTINCT FROM
       ROW(expected_quantity, expected_position, expected_client_name, expected_unit, expected_product_name,
           expected_supplier_sku, expected_unit_price, expected_shipping_eta, expected_revision_number,
           expected_revision_created_at) THEN
        RAISE EXCEPTION 'Purchase order item snapshots must exactly match the allocated offer revision and request line.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."lineTotalKopecks" <> NEW."quantity"::BIGINT * NEW."unitPriceKopecks"::BIGINT THEN
        RAISE EXCEPTION 'Purchase order item line total does not match quantity multiplied by unit price.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrderItem_validate"
BEFORE INSERT ON "SupplierPurchaseOrderItem"
FOR EACH ROW
EXECUTE FUNCTION "validate_supplier_purchase_order_item"();

CREATE FUNCTION "prevent_supplier_purchase_order_item_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Supplier purchase order item snapshots are immutable.'
        USING ERRCODE = '23514';
    RETURN OLD;
END;
$$;

CREATE TRIGGER "SupplierPurchaseOrderItem_immutable"
BEFORE UPDATE OR DELETE ON "SupplierPurchaseOrderItem"
FOR EACH ROW
EXECUTE FUNCTION "prevent_supplier_purchase_order_item_mutation"();

-- Deferred total validation makes an incomplete or inconsistent header impossible
-- to commit, while allowing the generator to insert header rows before line rows.
CREATE FUNCTION "validate_supplier_purchase_order_total"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    item_total NUMERIC;
    item_count BIGINT;
BEGIN
    SELECT COALESCE(SUM(item."lineTotalKopecks"), 0), COUNT(*)
      INTO item_total, item_count
      FROM "SupplierPurchaseOrderItem" item
     WHERE item."supplierPurchaseOrderId" = NEW."id"
       AND item."organizationId" = NEW."organizationId";

    IF item_count = 0 OR item_total <> NEW."totalKopecks"::NUMERIC THEN
        RAISE EXCEPTION 'Supplier purchase order total must equal the sum of its immutable lines.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "SupplierPurchaseOrder_total_deferred_trigger"
AFTER INSERT OR UPDATE ON "SupplierPurchaseOrder"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "validate_supplier_purchase_order_total"();

CREATE FUNCTION "validate_supplier_purchase_order_item_parent_total"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    header_total BIGINT;
    item_total NUMERIC;
    item_count BIGINT;
BEGIN
    SELECT purchase_order."totalKopecks"
      INTO header_total
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."id" = NEW."supplierPurchaseOrderId"
       AND purchase_order."organizationId" = NEW."organizationId";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier purchase order header was not found for its line.'
            USING ERRCODE = '23503';
    END IF;

    SELECT COALESCE(SUM(item."lineTotalKopecks"), 0), COUNT(*)
      INTO item_total, item_count
      FROM "SupplierPurchaseOrderItem" item
     WHERE item."supplierPurchaseOrderId" = NEW."supplierPurchaseOrderId"
       AND item."organizationId" = NEW."organizationId";

    IF item_count = 0 OR item_total <> header_total::NUMERIC THEN
        RAISE EXCEPTION 'Supplier purchase order total must equal the sum of its immutable lines.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "SupplierPurchaseOrderItem_parent_total_check"
AFTER INSERT ON "SupplierPurchaseOrderItem"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "validate_supplier_purchase_order_item_parent_total"();

-- Completing a procurement cycle is only legal after every requested unit has
-- an allocation and every allocation is represented by exactly one PO line.
CREATE FUNCTION "validate_procurement_request_completion"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD."status" IN ('COMPLETED', 'CANCELLED') AND NEW."status" <> OLD."status" THEN
        RAISE EXCEPTION 'Completed and cancelled procurement requests are terminal.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."status" <> OLD."status" AND NOT (
        (OLD."status" = 'DRAFT' AND NEW."status" IN ('IN_PROGRESS', 'COMPLETED', 'CANCELLED')) OR
        (OLD."status" = 'IN_PROGRESS' AND NEW."status" IN ('COMPLETED', 'CANCELLED'))
    ) THEN
        RAISE EXCEPTION 'Invalid procurement request status transition: % -> %.', OLD."status", NEW."status"
            USING ERRCODE = '23514';
    END IF;

    IF NEW."status" = 'COMPLETED' AND OLD."status" <> 'COMPLETED' THEN
        IF NOT EXISTS (
            SELECT 1 FROM "ProcurementRequestItem" item
             WHERE item."procurementRequestId" = NEW."id"
               AND item."organizationId" = NEW."organizationId"
        ) THEN
            RAISE EXCEPTION 'A procurement request without items cannot be completed.'
                USING ERRCODE = '23514';
        END IF;

        IF EXISTS (
            SELECT 1
              FROM "ProcurementRequestItem" item
              LEFT JOIN (
                  SELECT allocation."procurementRequestItemId", SUM(allocation."quantity"::NUMERIC) AS allocated
                    FROM "ProcurementAllocation" allocation
                   WHERE allocation."organizationId" = NEW."organizationId"
                   GROUP BY allocation."procurementRequestItemId"
              ) totals ON totals."procurementRequestItemId" = item."id"
             WHERE item."procurementRequestId" = NEW."id"
               AND item."organizationId" = NEW."organizationId"
               AND COALESCE(totals.allocated, 0) <> item."requestedQuantity"::NUMERIC
        ) THEN
            RAISE EXCEPTION 'Every procurement request item must be fully allocated before completion.'
                USING ERRCODE = '23514';
        END IF;

        IF EXISTS (
            SELECT 1
              FROM "ProcurementAllocation" allocation
              JOIN "ProcurementRequestItem" item
                ON item."id" = allocation."procurementRequestItemId"
               AND item."organizationId" = allocation."organizationId"
             WHERE item."procurementRequestId" = NEW."id"
               AND item."organizationId" = NEW."organizationId"
               AND NOT EXISTS (
                   SELECT 1 FROM "SupplierPurchaseOrderItem" po_item
                    WHERE po_item."allocationId" = allocation."id"
                      AND po_item."organizationId" = allocation."organizationId"
               )
        ) THEN
            RAISE EXCEPTION 'Every procurement allocation must be represented by a supplier purchase order item.'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "ProcurementRequest_status_guard"
BEFORE UPDATE OF "status" ON "ProcurementRequest"
FOR EACH ROW
EXECUTE FUNCTION "validate_procurement_request_completion"();

-- The function is the sole supported generation primitive. One locked request
-- serializes concurrent calls; unique keys provide a second idempotency barrier.
CREATE FUNCTION "generate_supplier_purchase_orders"(
    p_organization_id TEXT,
    p_procurement_request_id TEXT
)
RETURNS TABLE (
    "purchaseOrderId" TEXT,
    "orderNumber" TEXT,
    "supplierId" TEXT,
    "totalKopecks" BIGINT
)
LANGUAGE plpgsql
AS $$
DECLARE
    request_record RECORD;
    request_item_count BIGINT;
BEGIN
    SELECT request."id", request."organizationId", request."orderId", request."status", source_order."currency"
      INTO request_record
      FROM "ProcurementRequest" request
      JOIN "Order" source_order
        ON source_order."id" = request."orderId"
       AND source_order."organizationId" = request."organizationId"
     WHERE request."id" = p_procurement_request_id
       AND request."organizationId" = p_organization_id
     FOR UPDATE OF request;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Procurement request was not found in the supplied organization.'
            USING ERRCODE = '23503';
    END IF;

    IF request_record."status" = 'CANCELLED' THEN
        RAISE EXCEPTION 'A cancelled procurement request cannot generate supplier purchase orders.'
            USING ERRCODE = '23514';
    END IF;

    IF request_record."status" = 'COMPLETED' THEN
        IF NOT EXISTS (
            SELECT 1 FROM "SupplierPurchaseOrder" purchase_order
             WHERE purchase_order."organizationId" = p_organization_id
               AND purchase_order."procurementRequestId" = p_procurement_request_id
        ) OR EXISTS (
            SELECT 1
              FROM "ProcurementAllocation" allocation
              JOIN "ProcurementRequestItem" item
                ON item."id" = allocation."procurementRequestItemId"
               AND item."organizationId" = allocation."organizationId"
             WHERE item."procurementRequestId" = p_procurement_request_id
               AND item."organizationId" = p_organization_id
               AND NOT EXISTS (
                   SELECT 1 FROM "SupplierPurchaseOrderItem" po_item
                    WHERE po_item."allocationId" = allocation."id"
                      AND po_item."organizationId" = allocation."organizationId"
               )
        ) THEN
            RAISE EXCEPTION 'Completed procurement request has an inconsistent purchase order set.'
                USING ERRCODE = '23514';
        END IF;

        RETURN QUERY
        SELECT purchase_order."id", purchase_order."orderNumber", purchase_order."supplierId", purchase_order."totalKopecks"
          FROM "SupplierPurchaseOrder" purchase_order
         WHERE purchase_order."organizationId" = p_organization_id
           AND purchase_order."procurementRequestId" = p_procurement_request_id
         ORDER BY purchase_order."supplierId";
        RETURN;
    END IF;

    IF request_record."status" NOT IN ('DRAFT', 'IN_PROGRESS') THEN
        RAISE EXCEPTION 'Procurement request is not open for purchase order generation.'
            USING ERRCODE = '23514';
    END IF;

    SELECT COUNT(*) INTO request_item_count
      FROM "ProcurementRequestItem" item
     WHERE item."procurementRequestId" = p_procurement_request_id
       AND item."organizationId" = p_organization_id;

    IF request_item_count = 0 THEN
        RAISE EXCEPTION 'A procurement request without items cannot generate supplier purchase orders.'
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM "ProcurementRequestItem" item
          LEFT JOIN (
              SELECT allocation."procurementRequestItemId", SUM(allocation."quantity"::NUMERIC) AS allocated
                FROM "ProcurementAllocation" allocation
               WHERE allocation."organizationId" = p_organization_id
               GROUP BY allocation."procurementRequestItemId"
          ) totals ON totals."procurementRequestItemId" = item."id"
         WHERE item."procurementRequestId" = p_procurement_request_id
           AND item."organizationId" = p_organization_id
           AND COALESCE(totals.allocated, 0) <> item."requestedQuantity"::NUMERIC
    ) THEN
        RAISE EXCEPTION 'Every procurement request item must be fully allocated before purchase orders are generated.'
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM "ProcurementAllocation" allocation
          JOIN "ProcurementRequestItem" item
            ON item."id" = allocation."procurementRequestItemId"
           AND item."organizationId" = allocation."organizationId"
          JOIN "SupplierOffer" offer
            ON offer."id" = allocation."supplierOfferId"
           AND offer."organizationId" = allocation."organizationId"
          JOIN "OfferRevision" revision
            ON revision."id" = allocation."offerRevisionId"
           AND revision."supplierOfferId" = allocation."supplierOfferId"
           AND revision."organizationId" = allocation."organizationId"
         WHERE item."procurementRequestId" = p_procurement_request_id
           AND item."organizationId" = p_organization_id
           AND (
               offer."status" <> 'ACTIVE' OR
               revision."compatibility" <> 'CONFIRMED' OR
               (revision."minOrderQuantity" IS NOT NULL AND allocation."quantity" < revision."minOrderQuantity") OR
               (revision."availableQuantity" IS NOT NULL AND allocation."quantity" > revision."availableQuantity") OR
               (revision."validityDays" IS NOT NULL AND
                revision."createdAt" + make_interval(days => revision."validityDays") < CURRENT_TIMESTAMP)
           )
    ) THEN
        RAISE EXCEPTION 'An allocation references an inactive, unconfirmed, expired or out-of-limits offer revision.'
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        SELECT offer."supplierId"
          FROM "ProcurementAllocation" allocation
          JOIN "ProcurementRequestItem" item
            ON item."id" = allocation."procurementRequestItemId"
           AND item."organizationId" = allocation."organizationId"
          JOIN "SupplierOffer" offer
            ON offer."id" = allocation."supplierOfferId"
           AND offer."organizationId" = allocation."organizationId"
          JOIN "OfferRevision" revision
            ON revision."id" = allocation."offerRevisionId"
           AND revision."supplierOfferId" = allocation."supplierOfferId"
           AND revision."organizationId" = allocation."organizationId"
         WHERE item."procurementRequestId" = p_procurement_request_id
           AND item."organizationId" = p_organization_id
         GROUP BY offer."supplierId"
        HAVING SUM(allocation."quantity"::NUMERIC * revision."unitPriceKopecks"::NUMERIC) > 9223372036854775807::NUMERIC
    ) THEN
        RAISE EXCEPTION 'Supplier purchase order total exceeds the BIGINT amount range.'
            USING ERRCODE = '22003';
    END IF;

    INSERT INTO "SupplierPurchaseOrder" (
        "id", "organizationId", "procurementRequestId", "requestOrganizationId", "requestOrderId",
        "supplierId", "supplierOrganizationId", "currency",
        "supplierName", "supplierInn", "supplierKpp", "supplierAddress", "supplierEmail", "supplierPhone",
        "totalKopecks", "updatedAt"
    )
    SELECT
        gen_random_uuid()::TEXT,
        p_organization_id,
        p_procurement_request_id,
        p_organization_id,
        request_record."orderId",
        supplier."id",
        supplier."organizationId",
        request_record."currency",
        supplier."name",
        supplier."inn",
        supplier."kpp",
        supplier."address",
        supplier."email",
        supplier."phone",
        SUM(allocation."quantity"::NUMERIC * revision."unitPriceKopecks"::NUMERIC)::BIGINT,
        CURRENT_TIMESTAMP
    FROM "ProcurementAllocation" allocation
    JOIN "ProcurementRequestItem" item
      ON item."id" = allocation."procurementRequestItemId"
     AND item."organizationId" = allocation."organizationId"
    JOIN "SupplierOffer" offer
      ON offer."id" = allocation."supplierOfferId"
     AND offer."organizationId" = allocation."organizationId"
    JOIN "Supplier" supplier
      ON supplier."id" = offer."supplierId"
     AND supplier."organizationId" = offer."organizationId"
    JOIN "OfferRevision" revision
      ON revision."id" = allocation."offerRevisionId"
     AND revision."supplierOfferId" = allocation."supplierOfferId"
     AND revision."organizationId" = allocation."organizationId"
    WHERE item."procurementRequestId" = p_procurement_request_id
      AND item."organizationId" = p_organization_id
    GROUP BY supplier."id", supplier."organizationId", supplier."name", supplier."inn",
             supplier."kpp", supplier."address", supplier."email", supplier."phone"
    ON CONFLICT ("organizationId", "procurementRequestId", "supplierId") DO NOTHING;

    INSERT INTO "SupplierPurchaseOrderItem" (
        "id", "organizationId", "supplierPurchaseOrderId", "procurementRequestId",
        "allocationId", "allocationOrganizationId", "procurementRequestItemId", "requestItemOrganizationId",
        "supplierOfferId", "offerRevisionId", "offerRevisionOrganizationId",
        "sourceOrderItemId", "position", "clientName", "productName", "supplierSku",
        "quantity", "unit", "unitPriceKopecks", "lineTotalKopecks", "shippingEta",
        "offerRevisionNumber", "offerRevisionCreatedAt"
    )
    SELECT
        gen_random_uuid()::TEXT,
        purchase_order."organizationId",
        purchase_order."id",
        purchase_order."procurementRequestId",
        allocation."id",
        allocation."organizationId",
        item."id",
        item."organizationId",
        offer."id",
        revision."id",
        revision."organizationId",
        item."sourceOrderItemId",
        item."position",
        item."clientName",
        revision."productName",
        revision."supplierSku",
        allocation."quantity",
        item."unit",
        revision."unitPriceKopecks",
        allocation."quantity"::BIGINT * revision."unitPriceKopecks"::BIGINT,
        revision."shippingEta",
        revision."revisionNumber",
        revision."createdAt"
    FROM "ProcurementAllocation" allocation
    JOIN "ProcurementRequestItem" item
      ON item."id" = allocation."procurementRequestItemId"
     AND item."organizationId" = allocation."organizationId"
    JOIN "SupplierOffer" offer
      ON offer."id" = allocation."supplierOfferId"
     AND offer."organizationId" = allocation."organizationId"
    JOIN "OfferRevision" revision
      ON revision."id" = allocation."offerRevisionId"
     AND revision."supplierOfferId" = allocation."supplierOfferId"
     AND revision."organizationId" = allocation."organizationId"
    JOIN "SupplierPurchaseOrder" purchase_order
      ON purchase_order."organizationId" = allocation."organizationId"
     AND purchase_order."procurementRequestId" = item."procurementRequestId"
     AND purchase_order."supplierId" = offer."supplierId"
    WHERE item."procurementRequestId" = p_procurement_request_id
      AND item."organizationId" = p_organization_id
    ON CONFLICT ("allocationId", "allocationOrganizationId") DO NOTHING;

    UPDATE "ProcurementRequest"
       SET "status" = 'COMPLETED', "updatedAt" = CURRENT_TIMESTAMP
     WHERE "id" = p_procurement_request_id
       AND "organizationId" = p_organization_id;

    RETURN QUERY
    SELECT purchase_order."id", purchase_order."orderNumber", purchase_order."supplierId", purchase_order."totalKopecks"
      FROM "SupplierPurchaseOrder" purchase_order
     WHERE purchase_order."organizationId" = p_organization_id
       AND purchase_order."procurementRequestId" = p_procurement_request_id
     ORDER BY purchase_order."supplierId";
END;
$$;

COMMIT;
