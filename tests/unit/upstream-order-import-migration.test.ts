import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL(
    "../../prisma/migrations/20261228160000_add_source_order_import_identity/migration.sql",
    import.meta.url,
  ),
  "utf8",
).replace(/\r\n?/g, "\n");
const identityConstraintFixSql = readFileSync(
  new URL(
    "../../prisma/migrations/20270102180000_fix_order_external_identity_check/migration.sql",
    import.meta.url,
  ),
  "utf8",
).replace(/\r\n?/g, "\n");
const schemaSource = readFileSync(
  new URL("../../prisma/schema.prisma", import.meta.url),
  "utf8",
);

describe("upstream source-order import identity migration", () => {
  it("adds optional external identity and payload hash without backfilling legacy/demo orders", () => {
    expect(schemaSource).toContain("externalSource      String?");
    expect(schemaSource).toContain("externalId          String?");
    expect(schemaSource).toContain("externalPayloadHash String?");
    expect(schemaSource).toContain(
      'externalIdentityKey String?          @unique(map: "Order_external_identity_key")',
    );
    expect(schemaSource).toContain(
      "sourceOrderDate     DateTime?        @db.Date",
    );
    expect(migrationSql).toContain('ADD COLUMN "externalSource" TEXT');
    expect(migrationSql).toContain('ADD COLUMN "externalId" TEXT');
    expect(migrationSql).toContain('ADD COLUMN "externalPayloadHash" TEXT');
    expect(migrationSql).toContain('ADD COLUMN "sourceOrderDate" DATE');
    expect(migrationSql).toContain('ADD COLUMN "externalIdentityKey" TEXT');
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "Order_external_identity_key"',
    );
    expect(migrationSql).toContain('ON "Order"("externalIdentityKey")');
    expect(migrationSql).not.toContain('UPDATE "Order"');
  });

  it("requires all import identity fields together and validates the SHA-256 payload hash", () => {
    expect(migrationSql).toContain('"Order_external_identity_pair_check"');
    expect(migrationSql).toContain(
      '"externalSource" IS NULL AND "externalId" IS NULL AND "externalPayloadHash" IS NULL',
    );
    expect(migrationSql).toContain(
      "\"externalPayloadHash\" ~ '^[0-9a-f]{64}$'",
    );
    expect(migrationSql).toContain(
      '"externalIdentityKey" = "organizationId" || \':\' || "externalSource" || \':\' || "externalId"',
    );
  });

  it("explicitly requires a non-null external identity key in the database constraint", () => {
    expect(identityConstraintFixSql).toContain(
      'ADD CONSTRAINT "Order_external_identity_pair_check_v2"',
    );
    expect(identityConstraintFixSql).toContain(
      '"externalIdentityKey" IS NOT NULL',
    );
    expect(identityConstraintFixSql).toContain(
      '"externalIdentityKey" = "organizationId" || \':\' || "externalSource" || \':\' || "externalId"',
    );
    expect(identityConstraintFixSql).toContain(
      'VALIDATE CONSTRAINT "Order_external_identity_pair_check_v2"',
    );
    expect(identityConstraintFixSql).toContain(
      'DROP CONSTRAINT "Order_external_identity_pair_check"',
    );
    expect(identityConstraintFixSql).toMatch(
      /RENAME CONSTRAINT "Order_external_identity_pair_check_v2"\s+TO "Order_external_identity_pair_check"/,
    );
  });
});
