import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../app/api/health/route";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
}));

vi.mock("@/shared/lib/db/prisma", () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
  },
}));

const previousDatabaseUrl = process.env.DATABASE_URL;
const previousDemoMode = process.env.USE_DEMO_DATA;

beforeEach(() => {
  mocks.queryRaw.mockReset();
  delete process.env.DATABASE_URL;
  delete process.env.USE_DEMO_DATA;
});

afterEach(() => {
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrl;

  if (previousDemoMode === undefined) delete process.env.USE_DEMO_DATA;
  else process.env.USE_DEMO_DATA = previousDemoMode;
});

describe("GET /api/health", () => {
  it("reports the fixture mode when no database is configured", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      mode: "demo",
      databaseConfigured: false,
      databaseConnected: null,
    });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it("does not require PostgreSQL when the demo fixture is forced", async () => {
    process.env.DATABASE_URL = "postgresql://demo:demo@localhost:5432/demo";
    process.env.USE_DEMO_DATA = "true";

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      mode: "demo",
      databaseConfigured: true,
      databaseConnected: null,
    });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });

  it("checks PostgreSQL when database mode is active", async () => {
    process.env.DATABASE_URL = "postgresql://demo:demo@localhost:5432/demo";
    mocks.queryRaw.mockResolvedValue([{ result: 1 }]);

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      mode: "database",
      databaseConfigured: true,
      databaseConnected: true,
    });
    expect(mocks.queryRaw).toHaveBeenCalledOnce();
  });

  it("returns 503 when PostgreSQL cannot be reached", async () => {
    process.env.DATABASE_URL = "postgresql://demo:demo@localhost:5432/demo";
    mocks.queryRaw.mockRejectedValue(new Error("connection refused"));

    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: "error",
      mode: "database",
      databaseConfigured: true,
      databaseConnected: false,
    });
  });
});
