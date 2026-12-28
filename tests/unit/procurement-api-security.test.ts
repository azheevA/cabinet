import { describe, expect, it, vi } from "vitest";
import type { AuthContext } from "../../src/shared/lib/auth/session";
import type { Prisma } from "../../src/shared/lib/db/generated/client";
import { capabilitiesForRole, hasCapability } from "../../src/shared/lib/auth/policy";
import { AuthError } from "../../src/shared/lib/auth/errors";
import {
  lockProcurementActor,
  positiveInteger,
  procurementErrorResponse,
  readProcurementBody,
  writeProcurementAudit,
  requiredId,
} from "../../src/shared/lib/procurement/api";

const organizationId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const actor: AuthContext & { activeMembership: NonNullable<AuthContext["activeMembership"]> } = {
  sessionId: "33333333-3333-4333-8333-333333333333",
  userId,
  email: "actor@example.test",
  name: "Actor",
  activeOrganizationId: organizationId,
  activeMembership: {
    id: "44444444-4444-4444-8444-444444444444",
    organizationId,
    organizationName: "Tenant A",
    role: "OWNER",
  },
  memberships: [],
  expiresAt: new Date(Date.now() + 60_000),
};

function makeTx(input?: {
  membership?: { role: "OWNER" | "ADMIN" | "PROCUREMENT_MANAGER" | "BUYER" | "VIEWER"; status: "ACTIVE" | "SUSPENDED" } | null;
  isDemo?: boolean;
  sessionActive?: boolean;
}) {
  return {
    $queryRaw: vi.fn(async (query: TemplateStringsArray) =>
      query.join("").includes('"AuthSession"')
        ? (input?.sessionActive === false ? [] : [{ id: "55555555-5555-4555-8555-555555555555" }])
        : [{ id: organizationId }]),
    organizationMembership: {
      findUnique: vi.fn(async () => input?.membership === undefined
        ? { role: "OWNER", status: "ACTIVE" }
        : input.membership),
    },
    organization: {
      findUnique: vi.fn(async () => ({ isDemo: input?.isDemo ?? false })),
    },
  } as unknown as Prisma.TransactionClient;
}

describe("procurement authorization policy", () => {
  it("keeps read, allocation, and management capabilities separated by role", () => {
    expect(hasCapability("VIEWER", "view_procurement")).toBe(true);
    expect(hasCapability("VIEWER", "manage_suppliers")).toBe(false);
    expect(hasCapability("BUYER", "allocate_procurement")).toBe(true);
    expect(hasCapability("BUYER", "create_procurement_requests")).toBe(true);
    expect(hasCapability("PROCUREMENT_MANAGER", "create_procurement_requests")).toBe(true);
    expect(hasCapability("OWNER", "import_source_orders")).toBe(true);
    expect(hasCapability("ADMIN", "import_source_orders")).toBe(true);
    expect(hasCapability("PROCUREMENT_MANAGER", "import_source_orders")).toBe(true);
    expect(hasCapability("BUYER", "import_source_orders")).toBe(false);
    expect(hasCapability("VIEWER", "import_source_orders")).toBe(false);
    expect(hasCapability("VIEWER", "create_procurement_requests")).toBe(false);
    expect(hasCapability("BUYER", "manage_offers")).toBe(false);
    expect(hasCapability("PROCUREMENT_MANAGER", "manage_receipts")).toBe(true);
    expect(hasCapability("PROCUREMENT_MANAGER", "manage_members")).toBe(false);
    expect(hasCapability("ADMIN", "manage_members")).toBe(true);
    expect(hasCapability("ADMIN", "manage_organization")).toBe(false);
    expect(capabilitiesForRole("OWNER")).toContain("manage_organization");
  });

  it("rejects a server context whose active organization differs from its membership", async () => {
    const tx = makeTx();
    await expect(lockProcurementActor(
      tx,
      { ...actor, activeOrganizationId: "99999999-9999-4999-8999-999999999999" },
      "view_procurement",
    )).rejects.toMatchObject({ status: 401, code: "SESSION_ORGANIZATION_MISMATCH" });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it("re-reads active membership and role after taking the organization lock", async () => {
    const tx = makeTx({ membership: { role: "VIEWER", status: "ACTIVE" } });
    await expect(lockProcurementActor(tx, actor, "manage_suppliers", { write: true }))
      .rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it("rejects a mutation when membership was suspended after the initial session read", async () => {
    const tx = makeTx({ membership: { role: "OWNER", status: "SUSPENDED" } });
    await expect(lockProcurementActor(tx, actor, "manage_suppliers", { write: true }))
      .rejects.toMatchObject({ status: 403, code: "ORGANIZATION_ACCESS_DENIED" });
  });

  it("rejects a mutation when the session was revoked after the request was authenticated", async () => {
    const tx = makeTx({ sessionActive: false });
    await expect(lockProcurementActor(tx, actor, "manage_suppliers", { write: true }))
      .rejects.toMatchObject({ status: 401, code: "SESSION_INVALID" });
  });

  it("keeps demonstration organizations read-only for commercial writes", async () => {
    const tx = makeTx({ membership: { role: "OWNER", status: "ACTIVE" }, isDemo: true });
    await expect(lockProcurementActor(tx, actor, "manage_receipts", { write: true }))
      .rejects.toMatchObject({ status: 409, code: "DEMO_ORGANIZATION_READ_ONLY" });
  });

  it("binds audit actor and tenant to the verified server context", async () => {
    const create = vi.fn().mockResolvedValue({});
    const tx = { securityAuditEvent: { create } } as unknown as Prisma.TransactionClient;
    await writeProcurementAudit(tx, actor, "TEST_EVENT", {
      targetId: "resource-1",
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        eventType: "TEST_EVENT",
        actorUserId: userId,
        organizationId,
        metadata: { targetId: "resource-1" },
      },
    });
  });
});

describe("procurement API input boundary", () => {
  it("rejects client-supplied tenant and actor fields", async () => {
    const request = new Request("http://localhost/api/procurement/suppliers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Supplier", organizationId }),
    });
    await expect(readProcurementBody(request, ["name"]))
      .rejects.toMatchObject({ code: "TENANT_CONTEXT_FORBIDDEN", status: 400 });
  });

  it("rejects unknown write fields instead of silently persisting them", async () => {
    const request = new Request("http://localhost/api/procurement/suppliers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Supplier", isDemo: true }),
    });
    await expect(readProcurementBody(request, ["name"]))
      .rejects.toMatchObject({ code: "UNKNOWN_FIELD", status: 400 });
  });

  it("allows a bounded larger JSON body when a route explicitly raises its limit", async () => {
    const rows = Array.from({ length: 240 }, (_, index) => [String(index), "x".repeat(100)]);
    const request = new Request("http://localhost/api/procurement/orders/import/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rows }),
    });
    await expect(readProcurementBody(request, ["rows"], 64 * 1024))
      .resolves.toMatchObject({ rows });
  });

  it("validates resource identifiers and bounded integer values", () => {
    expect(requiredId(organizationId, "organizationId")).toBe(organizationId);
    expect(() => requiredId("not-an-id", "supplierId")).toThrow(AuthError);
    expect(positiveInteger(10, "quantity")).toBe(10);
    expect(() => positiveInteger(0, "quantity")).toThrow(AuthError);
    expect(() => positiveInteger(1.5, "quantity")).toThrow(AuthError);
  });
});


describe("procurement API error boundary", () => {
  it("maps known database constraint and concurrency conflicts to a safe 409", async () => {
    const response = procurementErrorResponse({
      code: "P2010",
      message: "raw SQL text must not be exposed",
      meta: { code: "P0001", message: "internal database detail" },
    }, "test operation");

    expect(response.status).toBe(409);
    const body = await response.json() as { message: string; code: string };
    expect(body).toMatchObject({ code: "PROCUREMENT_CONFLICT" });
    expect(JSON.stringify(body)).not.toContain("internal database detail");
  });

  it("maps Prisma missing-record errors to 404 without exposing driver details", async () => {
    const response = procurementErrorResponse({
      code: "P2025",
      message: "sensitive database record details",
    }, "test operation");

    expect(response.status).toBe(404);
    const body = await response.json() as { message: string; code: string };
    expect(body).toMatchObject({ code: "NOT_FOUND" });
    expect(JSON.stringify(body)).not.toContain("sensitive database record details");
  });
});
