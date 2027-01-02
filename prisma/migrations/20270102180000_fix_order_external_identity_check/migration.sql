BEGIN;

-- PostgreSQL CHECK constraints accept UNKNOWN, so equality alone does not
-- reject a NULL externalIdentityKey. Validate the stricter constraint before
-- replacing the original one.
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_external_identity_pair_check_v2"
  CHECK (
    (
      "externalSource" IS NULL
      AND "externalId" IS NULL
      AND "externalPayloadHash" IS NULL
      AND "externalIdentityKey" IS NULL
    )
    OR (
      "externalSource" IS NOT NULL
      AND btrim("externalSource") <> ''
      AND "externalId" IS NOT NULL
      AND btrim("externalId") <> ''
      AND "externalPayloadHash" IS NOT NULL
      AND "externalPayloadHash" ~ '^[0-9a-f]{64}$'
      AND "externalIdentityKey" IS NOT NULL
      AND "externalIdentityKey" = "organizationId" || ':' || "externalSource" || ':' || "externalId"
    )
  ) NOT VALID;

ALTER TABLE "Order"
  VALIDATE CONSTRAINT "Order_external_identity_pair_check_v2";

ALTER TABLE "Order"
  DROP CONSTRAINT "Order_external_identity_pair_check";

ALTER TABLE "Order"
  RENAME CONSTRAINT "Order_external_identity_pair_check_v2"
  TO "Order_external_identity_pair_check";

COMMIT;
