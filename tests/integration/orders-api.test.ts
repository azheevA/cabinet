import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET } from "../../app/api/orders/[number]/route";

const previousDatabaseUrl = process.env.DATABASE_URL;
const previousDemoMode = process.env.USE_DEMO_DATA;

beforeEach(() => {
  // Exercise the standalone public-demo mode without needing PostgreSQL in CI.
  delete process.env.DATABASE_URL;
  process.env.USE_DEMO_DATA = "true";
});

afterEach(() => {
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrl;

  if (previousDemoMode === undefined) delete process.env.USE_DEMO_DATA;
  else process.env.USE_DEMO_DATA = previousDemoMode;
});

describe("GET /api/orders/:number (Next.js Route Handler)", () => {
  it("returns the training order and its ten rows", async () => {
    const response = await GET(
      new Request("http://localhost/api/orders/853933"),
      { params: Promise.resolve({ number: "853933" }) }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.number).toBe("853933");
    expect(body.items).toHaveLength(10);
    expect(body.items.every((item: { databaseId: string | null }) => item.databaseId === null)).toBe(true);
    expect(body.totalKopecks).toBe(13_178_600);
  });

  it("does not expose non-demo order numbers without an authenticated session", async () => {
    const response = await GET(
      new Request("http://localhost/api/orders/853934"),
      { params: Promise.resolve({ number: "853934" }) }
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ message: "Заявка не найдена" });
  });

  it("returns 404 for an unknown order number", async () => {
    const response = await GET(
      new Request("http://localhost/api/orders/missing"),
      { params: Promise.resolve({ number: "missing" }) }
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ message: "Заявка не найдена" });
  });
});
