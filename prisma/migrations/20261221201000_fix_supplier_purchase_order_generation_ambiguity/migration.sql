-- RETURNS TABLE declares an OUT variable named supplierId. The generation
-- function also targets a table column with that name in ON CONFLICT. Resolve
-- that PL/pgSQL name collision in favor of table columns.
BEGIN;

CREATE OR REPLACE FUNCTION "generate_supplier_purchase_orders"(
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
#variable_conflict use_column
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
