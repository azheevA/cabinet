import { describe, expect, it } from "vitest";
import { assertSafeSeedTarget } from "../../prisma/seed-safety";

describe("assertSafeSeedTarget", () => {
  it("requires a database URL", () => {
    expect(() => assertSafeSeedTarget(undefined, {})).toThrow(
      "DATABASE_URL is required",
    );
  });

  it("accepts loopback PostgreSQL targets by default", () => {
    expect(
      assertSafeSeedTarget(
        "postgresql://cabinet:secret@localhost:5734/buyer_cabinet",
        {},
      ),
    ).toEqual({
      hostname: "localhost",
      database: "buyer_cabinet",
      label: "localhost/buyer_cabinet",
    });
  });

  it("accepts the Docker Compose database service by default", () => {
    expect(
      assertSafeSeedTarget("postgresql://cabinet:secret@db:5432/buyer_cabinet", {}),
    ).toMatchObject({ hostname: "db", database: "buyer_cabinet" });
  });

  it("blocks remote databases without explicit confirmation", () => {
    expect(() =>
      assertSafeSeedTarget(
        "postgresql://cabinet:secret@ep-example.neon.tech/buyer_cabinet",
        {},
      ),
    ).toThrow('Refusing to seed remote database "ep-example.neon.tech/buyer_cabinet"');
  });

  it("requires the exact remote host and database confirmation", () => {
    const databaseUrl =
      "postgresql://cabinet:secret@ep-example.neon.tech/buyer_cabinet";

    expect(() =>
      assertSafeSeedTarget(databaseUrl, {
        SEED_ALLOW_REMOTE: "true",
        SEED_CONFIRM_TARGET: "ep-example.neon.tech/another_database",
      }),
    ).toThrow("Remote seeding is disabled by default");

    expect(
      assertSafeSeedTarget(databaseUrl, {
        SEED_ALLOW_REMOTE: "true",
        SEED_CONFIRM_TARGET: "ep-example.neon.tech/buyer_cabinet",
      }),
    ).toMatchObject({
      hostname: "ep-example.neon.tech",
      database: "buyer_cabinet",
    });
  });

  it("blocks production and every Vercel environment", () => {
    expect(() =>
      assertSafeSeedTarget("postgresql://cabinet:secret@localhost:5432/demo", {
        NODE_ENV: "production",
      }),
    ).toThrow("Refusing to run the demo seed in a production or Vercel environment");
    expect(() =>
      assertSafeSeedTarget("postgresql://cabinet:secret@localhost:5432/demo", {
        VERCEL: "1",
      }),
    ).toThrow("Refusing to run the demo seed in a production or Vercel environment");

    expect(() =>
      assertSafeSeedTarget("postgresql://cabinet:secret@localhost:5432/demo", {
        VERCEL_ENV: "production",
      }),
    ).toThrow("Refusing to run the demo seed in a production or Vercel environment");
  });

  it("rejects connection URLs without a hostname or database name", () => {
    expect(() => assertSafeSeedTarget("postgresql:///buyer_cabinet", {})).toThrow(
      "DATABASE_URL must include a database hostname and database name",
    );
    expect(() => assertSafeSeedTarget("postgresql://localhost", {})).toThrow(
      "DATABASE_URL must include a database hostname and database name",
    );
  });

  it("rejects malformed or non-PostgreSQL connection URLs", () => {
    expect(() => assertSafeSeedTarget("not-a-url", {})).toThrow(
      "valid PostgreSQL connection URL",
    );
    expect(() =>
      assertSafeSeedTarget("mysql://cabinet:secret@localhost:3306/demo", {}),
    ).toThrow("must use the postgres or postgresql protocol");
  });
});
