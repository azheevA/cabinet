-- Persist supplier offers, immutable commercial revisions, and selected allocations.
-- No training fixtures are copied into the commercial tables by this migration.
BEGIN;

CREATE TYPE "SupplierOfferStatus" AS ENUM ('ACTIVE', 'WITHDRAWN');
CREATE TYPE "OfferCompatibility" AS ENUM ('CONFIRMED', 'REVIEW_REQUIRED');

-- Composite tenant key for supplier offers referencing a procurement line.
CREATE UNIQUE INDEX "ProcurementRequestItem_id_organizationId_key"
    ON "ProcurementRequestItem"("id", "organizationId");

CREATE TABLE "SupplierOffer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "procurementRequestItemId" TEXT NOT NULL,
    "requestItemOrganizationId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierOrganizationId" TEXT NOT NULL,
    "status" "SupplierOfferStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupplierOffer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierOffer_requestTenant_check"
        CHECK ("requestItemOrganizationId" = "organizationId"),
    CONSTRAINT "SupplierOffer_supplierTenant_check"
        CHECK ("supplierOrganizationId" = "organizationId")
);

CREATE TABLE "OfferRevision" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "supplierOfferId" TEXT NOT NULL,
    "supplierOfferOrganizationId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "productName" TEXT NOT NULL,
    "supplierSku" TEXT,
    "unitPriceKopecks" INTEGER NOT NULL,
    "availableQuantity" INTEGER,
    "minOrderQuantity" INTEGER,
    "shippingEta" TEXT NOT NULL,
    "validityDays" INTEGER,
    "compatibility" "OfferCompatibility" NOT NULL DEFAULT 'CONFIRMED',
    "recommendation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OfferRevision_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OfferRevision_tenant_check"
        CHECK ("supplierOfferOrganizationId" = "organizationId"),
    CONSTRAINT "OfferRevision_number_check" CHECK ("revisionNumber" > 0),
    CONSTRAINT "OfferRevision_productName_check" CHECK (length(btrim("productName")) > 0),
    CONSTRAINT "OfferRevision_shippingEta_check" CHECK (length(btrim("shippingEta")) > 0),
    CONSTRAINT "OfferRevision_price_check" CHECK ("unitPriceKopecks" >= 0),
    CONSTRAINT "OfferRevision_availableQuantity_check"
        CHECK ("availableQuantity" IS NULL OR "availableQuantity" >= 0),
    CONSTRAINT "OfferRevision_minOrderQuantity_check"
        CHECK ("minOrderQuantity" IS NULL OR "minOrderQuantity" > 0),
    CONSTRAINT "OfferRevision_validityDays_check"
        CHECK ("validityDays" IS NULL OR "validityDays" > 0)
);

CREATE TABLE "ProcurementAllocation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "procurementRequestItemId" TEXT NOT NULL,
    "supplierOfferId" TEXT NOT NULL,
    "supplierOfferItemId" TEXT NOT NULL,
    "supplierOfferOrganizationId" TEXT NOT NULL,
    "offerRevisionId" TEXT NOT NULL,
    "revisionSupplierOfferId" TEXT NOT NULL,
    "revisionOrganizationId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProcurementAllocation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProcurementAllocation_quantity_check" CHECK ("quantity" > 0),
    -- Duplicate relation scalars allow Prisma to model both composite FKs without
    -- reusing one scalar field in multiple relations.
    CONSTRAINT "ProcurementAllocation_offerItem_check"
        CHECK ("supplierOfferItemId" = "procurementRequestItemId"),
    CONSTRAINT "ProcurementAllocation_offerTenant_check"
        CHECK ("supplierOfferOrganizationId" = "organizationId"),
    CONSTRAINT "ProcurementAllocation_revisionOffer_check"
        CHECK ("revisionSupplierOfferId" = "supplierOfferId"),
    CONSTRAINT "ProcurementAllocation_revisionTenant_check"
        CHECK ("revisionOrganizationId" = "organizationId")
);

CREATE UNIQUE INDEX "SupplierOffer_id_organizationId_key"
    ON "SupplierOffer"("id", "organizationId");
CREATE UNIQUE INDEX "SupplierOffer_id_procurementRequestItemId_organizationId_key"
    ON "SupplierOffer"("id", "procurementRequestItemId", "organizationId");
CREATE INDEX "SupplierOffer_org_item_status_idx"
    ON "SupplierOffer"("organizationId", "procurementRequestItemId", "status");
CREATE INDEX "SupplierOffer_organizationId_supplierId_idx"
    ON "SupplierOffer"("organizationId", "supplierId");

CREATE UNIQUE INDEX "OfferRevision_supplierOfferId_revisionNumber_key"
    ON "OfferRevision"("supplierOfferId", "revisionNumber");
CREATE UNIQUE INDEX "OfferRevision_id_supplierOfferId_organizationId_key"
    ON "OfferRevision"("id", "supplierOfferId", "organizationId");
CREATE INDEX "OfferRevision_organizationId_supplierOfferId_revisionNumber_idx"
    ON "OfferRevision"("organizationId", "supplierOfferId", "revisionNumber");

CREATE UNIQUE INDEX "ProcurementAllocation_org_item_offer_key"
    ON "ProcurementAllocation"("organizationId", "procurementRequestItemId", "supplierOfferId");
CREATE INDEX "ProcurementAllocation_org_item_idx"
    ON "ProcurementAllocation"("organizationId", "procurementRequestItemId");
CREATE INDEX "ProcurementAllocation_organizationId_supplierOfferId_idx"
    ON "ProcurementAllocation"("organizationId", "supplierOfferId");

ALTER TABLE "SupplierOffer"
    ADD CONSTRAINT "SupplierOffer_requestItem_fkey"
    FOREIGN KEY ("procurementRequestItemId", "requestItemOrganizationId")
    REFERENCES "ProcurementRequestItem"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierOffer"
    ADD CONSTRAINT "SupplierOffer_supplier_fkey"
    FOREIGN KEY ("supplierId", "supplierOrganizationId")
    REFERENCES "Supplier"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OfferRevision"
    ADD CONSTRAINT "OfferRevision_supplierOffer_fkey"
    FOREIGN KEY ("supplierOfferId", "supplierOfferOrganizationId")
    REFERENCES "SupplierOffer"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProcurementAllocation"
    ADD CONSTRAINT "ProcurementAllocation_supplierOffer_fkey"
    FOREIGN KEY ("supplierOfferId", "supplierOfferItemId", "supplierOfferOrganizationId")
    REFERENCES "SupplierOffer"("id", "procurementRequestItemId", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProcurementAllocation"
    ADD CONSTRAINT "ProcurementAllocation_offerRevision_fkey"
    FOREIGN KEY ("offerRevisionId", "revisionSupplierOfferId", "revisionOrganizationId")
    REFERENCES "OfferRevision"("id", "supplierOfferId", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Requested-line snapshots are historical facts. A changed requirement belongs
-- in a new procurement cycle, not in an already-created request item.
CREATE FUNCTION "prevent_procurement_request_item_snapshot_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF ROW(
        NEW."organizationId",
        NEW."procurementRequestId",
        NEW."requestOrderId",
        NEW."sourceOrderId",
        NEW."sourceOrderItemId",
        NEW."position",
        NEW."clientName",
        NEW."requestedQuantity",
        NEW."unit"
    ) IS DISTINCT FROM ROW(
        OLD."organizationId",
        OLD."procurementRequestId",
        OLD."requestOrderId",
        OLD."sourceOrderId",
        OLD."sourceOrderItemId",
        OLD."position",
        OLD."clientName",
        OLD."requestedQuantity",
        OLD."unit"
    ) THEN
        RAISE EXCEPTION 'Procurement request item snapshots are immutable; create a new procurement cycle.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "ProcurementRequestItem_snapshot_immutable"
BEFORE UPDATE ON "ProcurementRequestItem"
FOR EACH ROW
EXECUTE FUNCTION "prevent_procurement_request_item_snapshot_mutation"();

-- Offers can only be opened while their procurement cycle is still active.
CREATE FUNCTION "validate_supplier_offer_parent"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    request_id TEXT;
    request_status "ProcurementRequestStatus";
BEGIN
    SELECT item."procurementRequestId"
      INTO request_id
      FROM "ProcurementRequestItem" item
     WHERE item."id" = NEW."procurementRequestItemId"
       AND item."organizationId" = NEW."organizationId"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Procurement request item was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    SELECT request."status"
      INTO request_status
      FROM "ProcurementRequest" request
     WHERE request."id" = request_id
       AND request."organizationId" = NEW."organizationId"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Procurement request was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    IF request_status IN ('COMPLETED', 'CANCELLED') OR NEW."status" <> 'ACTIVE' THEN
        RAISE EXCEPTION 'A supplier offer can only be created as active in an open procurement request.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierOffer_validate_parent"
BEFORE INSERT ON "SupplierOffer"
FOR EACH ROW
EXECUTE FUNCTION "validate_supplier_offer_parent"();

-- A revision number is allocated under the parent locks. This makes revision
-- ordering monotonic and prevents concurrent writers from inventing duplicates.
CREATE FUNCTION "validate_offer_revision_parent"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    request_id TEXT;
    request_status "ProcurementRequestStatus";
    offer_status "SupplierOfferStatus";
    next_revision_number INTEGER;
    request_item_id TEXT;
BEGIN
    SELECT offer."procurementRequestItemId"
      INTO request_item_id
      FROM "SupplierOffer" offer
     WHERE offer."id" = NEW."supplierOfferId"
       AND offer."organizationId" = NEW."organizationId";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier offer was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    SELECT item."procurementRequestId"
      INTO request_id
      FROM "ProcurementRequestItem" item
     WHERE item."id" = request_item_id
       AND item."organizationId" = NEW."organizationId"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Procurement request item was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    SELECT request."status"
      INTO request_status
      FROM "ProcurementRequest" request
     WHERE request."id" = request_id
       AND request."organizationId" = NEW."organizationId"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Procurement request was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    SELECT offer."status"
      INTO offer_status
      FROM "SupplierOffer" offer
     WHERE offer."id" = NEW."supplierOfferId"
       AND offer."organizationId" = NEW."organizationId"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Supplier offer was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    IF request_status IN ('COMPLETED', 'CANCELLED') OR offer_status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'A revision can only be added to an active offer in an open procurement request.'
            USING ERRCODE = '23514';
    END IF;

    SELECT COALESCE(MAX(revision."revisionNumber"), 0) + 1
      INTO next_revision_number
      FROM "OfferRevision" revision
     WHERE revision."supplierOfferId" = NEW."supplierOfferId";

    IF NEW."revisionNumber" <> next_revision_number THEN
        RAISE EXCEPTION 'Offer revision numbers must be sequential; expected revision %.', next_revision_number
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "OfferRevision_validate_parent"
BEFORE INSERT ON "OfferRevision"
FOR EACH ROW
EXECUTE FUNCTION "validate_offer_revision_parent"();

-- Revisions are append-only. A changed quote is a new revision, never an update
-- to commercial terms that may already be referenced by an allocation.
CREATE FUNCTION "prevent_offer_revision_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Offer revisions are immutable; insert a new revision instead.'
        USING ERRCODE = '23514';
    RETURN OLD;
END;
$$;

CREATE TRIGGER "OfferRevision_immutable"
BEFORE UPDATE OR DELETE ON "OfferRevision"
FOR EACH ROW
EXECUTE FUNCTION "prevent_offer_revision_mutation"();

-- Supplier identity and request-line ownership cannot be moved after creation.
-- An offer with an allocation cannot be withdrawn until that allocation is removed.
CREATE FUNCTION "guard_supplier_offer_update"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF ROW(NEW."organizationId", NEW."procurementRequestItemId", NEW."requestItemOrganizationId",
           NEW."supplierId", NEW."supplierOrganizationId")
       IS DISTINCT FROM
       ROW(OLD."organizationId", OLD."procurementRequestItemId", OLD."requestItemOrganizationId",
           OLD."supplierId", OLD."supplierOrganizationId") THEN
        RAISE EXCEPTION 'Supplier offer identity is immutable.'
            USING ERRCODE = '23514';
    END IF;

    IF OLD."status" = 'WITHDRAWN' AND NEW."status" = 'ACTIVE' THEN
        RAISE EXCEPTION 'A withdrawn supplier offer cannot be reactivated; create a new offer.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW."status" = 'WITHDRAWN' AND OLD."status" <> 'WITHDRAWN'
       AND EXISTS (
           SELECT 1
           FROM "ProcurementAllocation" allocation
           WHERE allocation."supplierOfferId" = OLD."id"
             AND allocation."organizationId" = OLD."organizationId"
       ) THEN
        RAISE EXCEPTION 'Remove the offer allocation before withdrawing this supplier offer.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "SupplierOffer_update_guard"
BEFORE UPDATE ON "SupplierOffer"
FOR EACH ROW
EXECUTE FUNCTION "guard_supplier_offer_update"();

-- Enforce allocation limits inside PostgreSQL. Locking the request item serializes
-- concurrent allocations for that line, so two writers cannot over-allocate it.
CREATE FUNCTION "validate_procurement_allocation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    requested_quantity INTEGER;
    offer_status "SupplierOfferStatus";
    request_status "ProcurementRequestStatus";
    available_quantity INTEGER;
    minimum_quantity INTEGER;
    validity_days INTEGER;
    revision_created_at TIMESTAMP(3);
    allocated_quantity BIGINT;
BEGIN
    IF TG_OP = 'UPDATE' AND ROW(
        NEW."organizationId",
        NEW."procurementRequestItemId",
        NEW."supplierOfferId",
        NEW."supplierOfferItemId",
        NEW."supplierOfferOrganizationId",
        NEW."offerRevisionId",
        NEW."revisionSupplierOfferId",
        NEW."revisionOrganizationId"
    ) IS DISTINCT FROM ROW(
        OLD."organizationId",
        OLD."procurementRequestItemId",
        OLD."supplierOfferId",
        OLD."supplierOfferItemId",
        OLD."supplierOfferOrganizationId",
        OLD."offerRevisionId",
        OLD."revisionSupplierOfferId",
        OLD."revisionOrganizationId"
    ) THEN
        RAISE EXCEPTION 'Allocation identity is immutable; delete and recreate it to select another offer revision.'
            USING ERRCODE = '23514';
    END IF;

    SELECT item."requestedQuantity"
      INTO requested_quantity
      FROM "ProcurementRequestItem" item
     WHERE item."id" = NEW."procurementRequestItemId"
       AND item."organizationId" = NEW."organizationId"
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Procurement request item was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    SELECT request."status"
      INTO request_status
      FROM "ProcurementRequest" request
      JOIN "ProcurementRequestItem" item
        ON item."procurementRequestId" = request."id"
       AND item."organizationId" = request."organizationId"
     WHERE item."id" = NEW."procurementRequestItemId"
       AND item."organizationId" = NEW."organizationId"
     FOR UPDATE OF request;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Procurement request was not found in this organization.'
            USING ERRCODE = '23503';
    END IF;

    IF request_status IN ('COMPLETED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Allocations are not allowed for a completed or cancelled procurement request.'
            USING ERRCODE = '23514';
    END IF;

    SELECT offer."status"
      INTO offer_status
      FROM "SupplierOffer" offer
     WHERE offer."id" = NEW."supplierOfferId"
       AND offer."organizationId" = NEW."organizationId"
       AND offer."procurementRequestItemId" = NEW."procurementRequestItemId"
     FOR UPDATE;

    IF NOT FOUND OR offer_status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Only an active supplier offer for this procurement line can be allocated.'
            USING ERRCODE = '23514';
    END IF;

    SELECT revision."availableQuantity",
           revision."minOrderQuantity",
           revision."validityDays",
           revision."createdAt"
      INTO available_quantity, minimum_quantity, validity_days, revision_created_at
      FROM "OfferRevision" revision
     WHERE revision."id" = NEW."offerRevisionId"
       AND revision."supplierOfferId" = NEW."supplierOfferId"
       AND revision."organizationId" = NEW."organizationId";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The selected offer revision does not belong to this supplier offer.'
            USING ERRCODE = '23503';
    END IF;

    IF minimum_quantity IS NOT NULL AND NEW."quantity" < minimum_quantity THEN
        RAISE EXCEPTION 'Allocation quantity is below the offer minimum order quantity.'
            USING ERRCODE = '23514';
    END IF;

    IF available_quantity IS NOT NULL AND NEW."quantity" > available_quantity THEN
        RAISE EXCEPTION 'Allocation quantity exceeds the available supplier stock.'
            USING ERRCODE = '23514';
    END IF;

    IF validity_days IS NOT NULL
       AND revision_created_at + make_interval(days => validity_days) < CURRENT_TIMESTAMP THEN
        RAISE EXCEPTION 'The selected supplier offer revision has expired.'
            USING ERRCODE = '23514';
    END IF;

    SELECT COALESCE(SUM(allocation."quantity"), 0)
      INTO allocated_quantity
      FROM "ProcurementAllocation" allocation
     WHERE allocation."organizationId" = NEW."organizationId"
       AND allocation."procurementRequestItemId" = NEW."procurementRequestItemId"
       AND allocation."id" <> NEW."id";

    IF allocated_quantity + NEW."quantity" > requested_quantity THEN
        RAISE EXCEPTION 'Allocated quantity exceeds the requested quantity for this procurement line.'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "ProcurementAllocation_validate"
BEFORE INSERT OR UPDATE ON "ProcurementAllocation"
FOR EACH ROW
EXECUTE FUNCTION "validate_procurement_allocation"();

COMMIT;
