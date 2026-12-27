import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  createAuditEvent: vi.fn(),
  transaction: vi.fn(),
  lockOrganizations: vi.fn(),
  findActiveMemberships: vi.fn(),
  createSession: vi.fn(),
}));

vi.mock("../../src/shared/lib/db/prisma", () => ({
  prisma: {
    authSession: {
      findUnique: mocks.findUnique,
      updateMany: mocks.updateMany,
    },
    securityAuditEvent: { create: mocks.createAuditEvent },
    $transaction: mocks.transaction,
  },
}));
vi.mock("../../src/shared/lib/auth/tokens", () => ({
  hashOpaqueToken: () => "hashed-session-token",
  createOpaqueToken: () => "new-session-token".padEnd(43, "x"),
}));

import { getAuthContextFromToken } from "../../src/shared/lib/auth/session";

const token = "t".repeat(43);

function sessionRecord(memberships: unknown[], activeOrganizationId: string | null = null) {
  const now = new Date();
  return {
    id: "session-1",
    userId: "user-1",
    activeOrganizationId,
    expiresAt: new Date(now.getTime() + 60_000),
    revokedAt: null,
    lastSeenAt: now,
    user: {
      id: "user-1",
      email: "sumi@example.test",
      name: "Sumi",
      status: "ACTIVE",
      memberships,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.createAuditEvent.mockResolvedValue({});
  mocks.lockOrganizations.mockResolvedValue([]);
  mocks.createSession.mockResolvedValue({});
  mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => callback({
    $queryRaw: mocks.lockOrganizations,
    organizationMembership: { findMany: mocks.findActiveMemberships },
    authSession: { create: mocks.createSession },
    securityAuditEvent: { create: mocks.createAuditEvent },
  }));
});

describe("createSession membership requirement", () => {
  it("does not persist a session when the transactional membership re-check finds no active memberships", async () => {
    mocks.findActiveMemberships.mockResolvedValue([]);

    const { createSession } = await import("../../src/shared/lib/auth/session");
    await expect(createSession("user-1", { eventType: "AUTH_LOGIN_SUCCEEDED" })).resolves.toBeNull();

    expect(mocks.lockOrganizations).toHaveBeenCalledOnce();
    expect(mocks.findActiveMemberships).toHaveBeenCalledWith({
      where: { userId: "user-1", status: "ACTIVE" },
      include: { organization: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });
    expect(mocks.createSession).not.toHaveBeenCalled();
    expect(mocks.createAuditEvent).not.toHaveBeenCalled();
  });

  it("persists a session and derives its organization from a currently active membership", async () => {
    mocks.findActiveMemberships.mockResolvedValue([{
      id: "membership-1",
      organizationId: "organization-1",
      role: "BUYER",
      organization: { id: "organization-1", name: "Nova" },
    }]);

    const { createSession } = await import("../../src/shared/lib/auth/session");
    const result = await createSession("user-1", { eventType: "AUTH_LOGIN_SUCCEEDED" });

    expect(result).toMatchObject({
      activeOrganizationId: "organization-1",
      activeMembership: {
        id: "membership-1",
        organizationId: "organization-1",
        organizationName: "Nova",
        role: "BUYER",
      },
      memberships: [{ organizationId: "organization-1", role: "BUYER" }],
    });
    expect(mocks.createSession).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        activeOrganizationId: "organization-1",
        tokenHash: "hashed-session-token",
      }),
    });
    expect(mocks.createAuditEvent).toHaveBeenCalledWith({
      data: {
        eventType: "AUTH_LOGIN_SUCCEEDED",
        actorUserId: "user-1",
        organizationId: "organization-1",
      },
    });
  });
});

describe("getAuthContextFromToken membership requirement", () => {
  it("revokes a legacy active session when the user has no active memberships", async () => {
    mocks.findUnique.mockResolvedValue(sessionRecord([]));

    await expect(getAuthContextFromToken(token)).resolves.toBeNull();

    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "session-1", revokedAt: null }),
      data: expect.objectContaining({ revokedAt: expect.any(Date) }),
    }));
    expect(mocks.createAuditEvent).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: "SESSION_WITHOUT_ACTIVE_MEMBERSHIP_REVOKED",
        actorUserId: "user-1",
      }),
    });
  });

  it("keeps multi-organization sessions authenticated while active memberships remain", async () => {
    mocks.findUnique.mockResolvedValue(sessionRecord([
      {
        id: "membership-1",
        organizationId: "organization-1",
        role: "BUYER",
        organization: { id: "organization-1", name: "Nova" },
      },
      {
        id: "membership-2",
        organizationId: "organization-2",
        role: "VIEWER",
        organization: { id: "organization-2", name: "Orbit" },
      },
    ]));

    const context = await getAuthContextFromToken(token);

    expect(context).toMatchObject({
      userId: "user-1",
      activeOrganizationId: null,
      activeMembership: null,
      memberships: [
        { organizationId: "organization-1", role: "BUYER" },
        { organizationId: "organization-2", role: "VIEWER" },
      ],
    });
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.createAuditEvent).not.toHaveBeenCalled();
  });
});
