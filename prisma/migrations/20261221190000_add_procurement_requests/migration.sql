-- Persist procurement cycles and a snapshot of their requested source lines.
-- This migration is additive. It does not recreate or rewrite Order / OrderItem records.
BEGIN;

CREATE TYPE "ProcurementRequestStatus" AS ENUM (
    'DRAFT',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED'
);

-- The composite key lets a procurement line reference an OrderItem and prove
-- that the item belongs to the same source Order.
CREATE UNIQUE INDEX "OrderItem_id_orderId_key"
    ON "OrderItem"("id", "orderId");

CREATE TABLE "ProcurementRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "cycleNumber" INTEGER NOT NULL DEFAULT 1,
    "status" "ProcurementRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProcurementRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProcurementRequest_cycleNumber_check" CHECK ("cycleNumber" > 0)
);

CREATE TABLE "ProcurementRequestItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "procurementRequestId" TEXT NOT NULL,
    "requestOrderId" TEXT NOT NULL,
    "sourceOrderId" TEXT NOT NULL,
    "sourceOrderItemId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "clientName" TEXT NOT NULL,
    "requestedQuantity" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProcurementRequestItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProcurementRequestItem_position_check" CHECK ("position" > 0),
    CONSTRAINT "ProcurementRequestItem_quantity_check" CHECK ("requestedQuantity" > 0),
    -- These columns are separate relation keys so Prisma can model both composite
    -- foreign keys without reusing one scalar field in two relations.
    CONSTRAINT "ProcurementRequestItem_sameOrder_check" CHECK ("requestOrderId" = "sourceOrderId")
);

CREATE UNIQUE INDEX "ProcurementRequest_organizationId_orderId_cycleNumber_key"
    ON "ProcurementRequest"("organizationId", "orderId", "cycleNumber");
CREATE UNIQUE INDEX "ProcurementRequest_id_organizationId_orderId_key"
    ON "ProcurementRequest"("id", "organizationId", "orderId");
CREATE INDEX "ProcurementRequest_organizationId_status_createdAt_idx"
    ON "ProcurementRequest"("organizationId", "status", "createdAt");

CREATE UNIQUE INDEX "ProcurementRequestItem_procurementRequestId_sourceOrderItemId_key"
    ON "ProcurementRequestItem"("procurementRequestId", "sourceOrderItemId");
CREATE INDEX "ProcurementRequestItem_organizationId_procurementRequestId_idx"
    ON "ProcurementRequestItem"("organizationId", "procurementRequestId");
CREATE INDEX "ProcurementRequestItem_sourceOrderId_sourceOrderItemId_idx"
    ON "ProcurementRequestItem"("sourceOrderId", "sourceOrderItemId");

ALTER TABLE "ProcurementRequest"
    ADD CONSTRAINT "ProcurementRequest_orderId_organizationId_fkey"
    FOREIGN KEY ("orderId", "organizationId")
    REFERENCES "Order"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProcurementRequestItem"
    ADD CONSTRAINT "ProcurementRequestItem_request_fkey"
    FOREIGN KEY ("procurementRequestId", "organizationId", "requestOrderId")
    REFERENCES "ProcurementRequest"("id", "organizationId", "orderId")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProcurementRequestItem"
    ADD CONSTRAINT "ProcurementRequestItem_sourceOrderItem_fkey"
    FOREIGN KEY ("sourceOrderItemId", "sourceOrderId")
    REFERENCES "OrderItem"("id", "orderId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill only the known training order. Other orders remain untouched and can
-- receive a procurement cycle through an explicit application workflow later.
INSERT INTO "ProcurementRequest" (
    "id", "organizationId", "orderId", "cycleNumber", "status", "createdAt", "updatedAt"
)
SELECT
    '20000000-0000-4000-8000-000000000001',
    order_record."organizationId",
    order_record."id",
    1,
    'DRAFT',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "Order" AS order_record
WHERE order_record."number" = '853933'
  AND order_record."organizationId" = '10000000-0000-4000-8000-000000000001'
ON CONFLICT ("organizationId", "orderId", "cycleNumber") DO NOTHING;

-- Copy the source identity plus a small, immutable-in-intent snapshot of the
-- requested line. The FK retains the exact OrderItem UUID; the snapshot protects
-- the procurement record from later edits to the source description/quantity.
INSERT INTO "ProcurementRequestItem" (
    "id",
    "organizationId",
    "procurementRequestId",
    "requestOrderId",
    "sourceOrderId",
    "sourceOrderItemId",
    "position",
    "clientName",
    "requestedQuantity",
    "unit"
)
SELECT
    gen_random_uuid()::text,
    request_record."organizationId",
    request_record."id",
    request_record."orderId",
    source_item."orderId",
    source_item."id",
    source_item."position",
    source_item."clientName",
    source_item."quantity",
    source_item."unit"
FROM "ProcurementRequest" AS request_record
JOIN "Order" AS order_record
  ON order_record."id" = request_record."orderId"
 AND order_record."organizationId" = request_record."organizationId"
JOIN "OrderItem" AS source_item
  ON source_item."orderId" = order_record."id"
WHERE order_record."number" = '853933'
  AND request_record."cycleNumber" = 1
  AND request_record."organizationId" = '10000000-0000-4000-8000-000000000001'
ON CONFLICT ("procurementRequestId", "sourceOrderItemId") DO NOTHING;

COMMIT;
