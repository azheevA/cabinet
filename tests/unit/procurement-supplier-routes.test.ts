import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  requireActor: vi.fn(),
}));

vi.mock("@/shared/lib/db/prisma", () => ({
  prisma: {
    supplier: {
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
    },
  },
}));

vi.mock("@/shared/lib/procurement/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/procurement/api")>();
  return { ...actual, requireProcurementActor: mocks.requireActor };
});

import { GET as listSuppliers } from "../../app/api/procurement/suppliers/route";
import { GET as getSupplier } from "../../app/api/procurement/suppliers/[supplierId]/route";

const tenantA = "11111111-1111-4111-8111-111111111111";
const tenantB = "99999999-9999-4999-8999-999999999999";
const supplierId = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireActor.mockResolvedValue({
    userId: "33333333-3333-4333-8333-333333333333",
    activeMembership: { organizationId: tenantA, role: "OWNER" },
  });
});

describe("tenant-scoped supplier routes", () => {
  it("never allows a query parameter to override the session tenant", async () => {
    mocks.findMany.mockResolvedValue([]);
    const response = await listSuppliers(new Request(
      `http://localhost/api/procurement/suppliers?organizationId=${tenantB}&limit=25`,
    ));
    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: tenantA },
    }));
  });

  it("returns 404 for a supplier id that is not present in the active tenant", async () => {
    mocks.findFirst.mockResolvedValue(null);
    const response = await getSupplier(
      new Request("http://localhost/api/procurement/suppliers"),
      { params: Promise.resolve({ supplierId }) },
    );
    expect(response.status).toBe(404);
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: supplierId, organizationId: tenantA },
    }));
  });
});
