-- Adds stable, tenant-scoped identity for orders imported from CSV/XLSX.
-- Existing demo and legacy orders remain unchanged (all fields stay NULL).
ALTER TABLE "Order"
  ADD COLUMN "externalSource" TEXT,
  ADD COLUMN "externalId" TEXT,
  ADD COLUMN "externalPayloadHash" TEXT,
  ADD COLUMN "externalIdentityKey" TEXT,
  ADD COLUMN "sourceOrderDate" DATE;

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_external_identity_pair_check"
  CHECK (
    ("externalSource" IS NULL AND "externalId" IS NULL AND "externalPayloadHash" IS NULL AND "externalIdentityKey" IS NULL)
    OR (
      "externalSource" IS NOT NULL AND btrim("externalSource") <> ''
      AND "externalId" IS NOT NULL AND btrim("externalId") <> ''
      AND "externalPayloadHash" IS NOT NULL
      AND "externalPayloadHash" ~ '^[0-9a-f]{64}$'
      AND "externalIdentityKey" = "organizationId" || ':' || "externalSource" || ':' || "externalId"
    )
  );

CREATE UNIQUE INDEX "Order_external_identity_key"
  ON "Order"("externalIdentityKey");
