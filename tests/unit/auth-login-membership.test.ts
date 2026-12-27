import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  verifyPassword: vi.fn(),
  assertSameOrigin: vi.fn(),
  readJsonObject: vi.fn(async (request: Request) => request.json()),
  createLoginRateLimitKeys: vi.fn(() => ({ email: "email-key", ip: "ip-key" })),
  getClientIpKey: vi.fn(() => "client-ip-key"),
  getLoginRateLimitDelay: vi.fn(async () => 0),
  recordLoginFailure: vi.fn(async () => undefined),
  clearLoginRateLimit: vi.fn(async () => undefined),
  createSession: vi.fn(),
  setSessionCookie: vi.fn(async () => undefined),
  roleCapabilities: vi.fn(() => ["view_orders"]),
  writeSecurityAuditEvent: vi.fn(async () => undefined),
}));

vi.mock("@/shared/lib/db/prisma", () => ({
  prisma: { user: { findUnique: mocks.findUser } },
}));
vi.mock("@/shared/lib/auth/csrf", () => ({
  assertSameOrigin: mocks.assertSameOrigin,
  readJsonObject: mocks.readJsonObject,
}));
vi.mock("@/shared/lib/auth/rate-limit", () => ({
  clearLoginRateLimit: mocks.clearLoginRateLimit,
  createLoginRateLimitKeys: mocks.createLoginRateLimitKeys,
  getLoginRateLimitDelay: mocks.getLoginRateLimitDelay,
  recordLoginFailure: mocks.recordLoginFailure,
}));
vi.mock("@/shared/lib/auth/tokens", () => ({
  getClientIpKey: mocks.getClientIpKey,
  normalizeEmail: (value: string) => value.trim().toLowerCase(),
}));
vi.mock("@/shared/lib/auth/password", () => ({ verifyPassword: mocks.verifyPassword }));
vi.mock("@/shared/lib/auth/session", () => ({
  createSession: mocks.createSession,
  roleCapabilities: mocks.roleCapabilities,
  setSessionCookie: mocks.setSessionCookie,
}));
vi.mock("@/shared/lib/auth/audit", () => ({
  writeSecurityAuditEvent: mocks.writeSecurityAuditEvent,
}));

import { POST } from "../../app/api/auth/login/route";

function loginRequest() {
  return new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      host: "localhost:3000",
    },
    body: JSON.stringify({ email: "sumi@example.test", password: "Correct-Horse-Battery-Staple-2026" }),
  });
}

const activeMembership = {
  id: "membership-1",
  organizationId: "organization-1",
  organization: { id: "organization-1", name: "Nova" },
  role: "BUYER",
};

const activeUser = {
  id: "user-1",
  email: "sumi@example.test",
  name: "Sumi",
  passwordHash: "scrypt$test",
  status: "ACTIVE",
  memberships: [activeMembership],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getLoginRateLimitDelay.mockResolvedValue(0);
  mocks.verifyPassword.mockResolvedValue(true);
});

describe("POST /api/auth/login membership requirement", () => {
  it("rejects a suspended-only user without creating a session or setting a cookie", async () => {
    mocks.findUser.mockResolvedValue({ ...activeUser, memberships: [] });

    const response = await POST(loginRequest());
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(mocks.recordLoginFailure).toHaveBeenCalledOnce();
    expect(mocks.writeSecurityAuditEvent).toHaveBeenCalledWith({
      eventType: "AUTH_LOGIN_FAILED",
      metadata: { rateLimitKey: "email-key" },
    });
    expect(mocks.createSession).not.toHaveBeenCalled();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
  });

  it("rejects the login if membership was suspended before the transactional session re-check", async () => {
    mocks.findUser.mockResolvedValue(activeUser);
    mocks.createSession.mockResolvedValue(null);

    const response = await POST(loginRequest());
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(mocks.createSession).toHaveBeenCalledWith("user-1", { eventType: "AUTH_LOGIN_SUCCEEDED" });
    expect(mocks.recordLoginFailure).toHaveBeenCalledOnce();
    expect(mocks.setSessionCookie).not.toHaveBeenCalled();
    expect(mocks.clearLoginRateLimit).not.toHaveBeenCalled();
  });

  it("creates a session only for users with active memberships", async () => {
    const session = {
      rawToken: "r".repeat(43),
      expiresAt: new Date(Date.now() + 60_000),
      activeOrganizationId: "organization-1",
      activeMembership: {
        id: "membership-1",
        organizationId: "organization-1",
        organizationName: "Nova",
        role: "BUYER",
      },
      memberships: [{
        id: "membership-1",
        organizationId: "organization-1",
        organizationName: "Nova",
        role: "BUYER",
      }],
    };
    mocks.findUser.mockResolvedValue(activeUser);
    mocks.createSession.mockResolvedValue(session);

    const response = await POST(loginRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      authenticated: true,
      activeOrganizationId: "organization-1",
      memberships: [{ organizationId: "organization-1", role: "BUYER" }],
      capabilities: ["view_orders"],
    });
    expect(mocks.createSession).toHaveBeenCalledOnce();
    expect(mocks.setSessionCookie).toHaveBeenCalledWith(session.rawToken, session.expiresAt);
    expect(mocks.clearLoginRateLimit).toHaveBeenCalledOnce();
  });
});
