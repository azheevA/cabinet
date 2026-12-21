-- Keep the schema change and guarded data backfill atomic on PostgreSQL.
BEGIN;

-- Create the tenant root and a single explicit demo organization for the known fixture.
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

INSERT INTO "Organization" ("id", "name", "isDemo", "updatedAt")
VALUES (
    '10000000-0000-4000-8000-000000000001',
    'Демонстрационная организация',
    true,
    CURRENT_TIMESTAMP
);

-- Add the tenant key as nullable, backfill existing orders, then enforce NOT NULL.
ALTER TABLE "Order" ADD COLUMN "organizationId" TEXT;

UPDATE "Order" AS order_record
SET "organizationId" = '10000000-0000-4000-8000-000000000001'
FROM "Payer" AS payer
JOIN "Invoice" AS invoice ON invoice."orderId" = payer."orderId"
WHERE payer."orderId" = order_record."id"
  AND payer."isFictional" = true
  AND invoice."isTraining" = true
  AND order_record."number" = '853933';

-- Do not silently assign unknown legacy orders to the demo tenant.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Order" WHERE "organizationId" IS NULL) THEN
        RAISE EXCEPTION
            'Cannot safely assign an organization to every legacy Order. Review remaining rows and backfill them explicitly before retrying.';
    END IF;
END
$$;

ALTER TABLE "Order" ALTER COLUMN "organizationId" SET NOT NULL;

CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "inn" TEXT,
    "kpp" TEXT,
    "address" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Order_organizationId_createdAt_idx" ON "Order"("organizationId", "createdAt");
CREATE UNIQUE INDEX "Order_id_organizationId_key" ON "Order"("id", "organizationId");

CREATE INDEX "Supplier_organizationId_name_idx" ON "Supplier"("organizationId", "name");
CREATE INDEX "Supplier_organizationId_inn_idx" ON "Supplier"("organizationId", "inn");
CREATE UNIQUE INDEX "Supplier_id_organizationId_key" ON "Supplier"("id", "organizationId");

ALTER TABLE "Order" ADD CONSTRAINT "Order_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
