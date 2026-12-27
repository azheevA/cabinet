import "server-only";
import { cookies } from "next/headers";
import type { OrganizationRole } from "../db/generated/client";
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from "./constants";
import { AuthError } from "./errors";
import { capabilitiesForRole, requireCapabilityForRole, type Capability } from "./policy";
import { hashOpaqueToken, createOpaqueToken } from "./tokens";

export interface AuthMembership {
  id: string;
  organizationId: string;
  organizationName: string;
  role: OrganizationRole;
}

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  name: string;
  activeOrganizationId: string | null;
  activeMembership: AuthMembership | null;
  memberships: AuthMembership[];
  expiresAt: Date;
}

export async function createSession(
  userId: string,
  audit?: { eventType: string },
): Promise<{
  rawToken: string;
  expiresAt: Date;
  activeOrganizationId: string | null;
  activeMembership: AuthMembership | null;
  memberships: AuthMembership[];
} | null> {
  const { prisma } = await import("../db/prisma");
  const rawToken = createOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  return prisma.$transaction(async (tx) => {
    // Membership changes lock their Organization row first. Lock all currently
    // active organizations in a stable order, then re-read memberships so a
    // concurrent suspension cannot slip between the login check and session
    // creation.
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT o."id"
      FROM "Organization" AS o
      WHERE EXISTS (
        SELECT 1
        FROM "OrganizationMembership" AS m
        WHERE m."organizationId" = o."id"
          AND m."userId" = ${userId}
          AND m."status"::text = 'ACTIVE'
      )
      ORDER BY o."id"
      FOR UPDATE OF o
    `;

    const activeMembershipRows = await tx.organizationMembership.findMany({
      where: { userId, status: "ACTIVE" },
      include: { organization: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });

    // A user without any active tenant membership must never receive a login
    // session. null lets the route return the same generic invalid-credentials
    // response as other rejected login attempts.
    if (activeMembershipRows.length === 0) return null;

    const memberships: AuthMembership[] = activeMembershipRows.map((membership) => ({
      id: membership.id,
      organizationId: membership.organizationId,
      organizationName: membership.organization.name,
      role: membership.role,
    }));
    const activeOrganizationId = memberships.length === 1 ? memberships[0].organizationId : null;
    const activeMembership = memberships.find(
      (membership) => membership.organizationId === activeOrganizationId,
    ) ?? null;

    await tx.authSession.create({
      data: {
        tokenHash: hashOpaqueToken(rawToken),
        userId,
        activeOrganizationId,
        expiresAt,
      },
    });
    if (audit) {
      await tx.securityAuditEvent.create({
        data: { eventType: audit.eventType, actorUserId: userId, organizationId: activeOrganizationId },
      });
    }

    return { rawToken, expiresAt, activeOrganizationId, activeMembership, memberships };
  });
}

export async function setSessionCookie(rawToken: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    maxAge: SESSION_TTL_SECONDS,
    priority: "high",
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  });
}

export async function getCurrentAuthContext(request?: Request): Promise<AuthContext | null> {
  let token: string | undefined;
  if (request) {
    const cookieHeader = request.headers.get("cookie") ?? "";
    for (const part of cookieHeader.split(";")) {
      const separator = part.indexOf("=");
      if (separator < 0) continue;
      if (part.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
        token = part.slice(separator + 1).trim();
        break;
      }
    }
  } else {
    const cookieStore = await cookies();
    token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  }
  return getAuthContextFromToken(token ?? null);
}

export async function getAuthContextFromToken(rawToken: string | null): Promise<AuthContext | null> {
  if (!rawToken || !/^[A-Za-z0-9_-]{43}$/.test(rawToken)) return null;

  const { prisma } = await import("../db/prisma");
  const now = new Date();
  const session = await prisma.authSession.findUnique({
    where: { tokenHash: hashOpaqueToken(rawToken) },
    include: {
      user: {
        include: {
          memberships: {
            where: { status: "ACTIVE" },
            include: { organization: { select: { id: true, name: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });

  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= now ||
    session.user.status !== "ACTIVE"
  ) {
    return null;
  }

  const memberships: AuthMembership[] = session.user.memberships.map((membership) => ({
    id: membership.id,
    organizationId: membership.organizationId,
    organizationName: membership.organization.name,
    role: membership.role,
  }));

  // Existing sessions created by older code (or left behind after membership
  // changes) are not authentication credentials without at least one active
  // organization membership. Revoke them rather than returning an identity-only
  // authenticated context with no tenant authorization.
  if (memberships.length === 0) {
    const revoked = await prisma.authSession.updateMany({
      where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    if (revoked.count === 1) {
      await prisma.securityAuditEvent.create({
        data: {
          eventType: "SESSION_WITHOUT_ACTIVE_MEMBERSHIP_REVOKED",
          actorUserId: session.userId,
          organizationId: session.activeOrganizationId,
        },
      });
    }
    return null;
  }

  const activeMembership = memberships.find(
    (membership) => membership.organizationId === session.activeOrganizationId,
  ) ?? null;

  if (session.activeOrganizationId && !activeMembership) {
    await prisma.$transaction(async (tx) => {
      const cleared = await tx.authSession.updateMany({
        where: { id: session.id, activeOrganizationId: session.activeOrganizationId, revokedAt: null },
        data: { activeOrganizationId: null },
      });
      if (cleared.count === 1) {
        await tx.securityAuditEvent.create({
          data: {
            eventType: "SESSION_ORGANIZATION_ACCESS_REVOKED",
            actorUserId: session.userId,
            organizationId: session.activeOrganizationId,
          },
        });
      }
    });
  }

  if (now.getTime() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await prisma.authSession.updateMany({
      where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
      data: { lastSeenAt: now },
    });
  }

  return {
    sessionId: session.id,
    userId: session.userId,
    email: session.user.email,
    name: session.user.name,
    activeOrganizationId: activeMembership?.organizationId ?? null,
    activeMembership,
    memberships,
    expiresAt: session.expiresAt,
  };
}

export async function requireAuthenticatedUser(request?: Request): Promise<AuthContext> {
  const context = await getCurrentAuthContext(request);
  if (!context) throw new AuthError("Требуется вход в систему", 401, "UNAUTHENTICATED");
  return context;
}

export function requireActiveMembership(context: AuthContext): AuthMembership {
  if (!context.activeMembership) {
    throw new AuthError("Выберите активную организацию", 409, "ACTIVE_ORGANIZATION_REQUIRED");
  }
  return context.activeMembership;
}

export async function requireCapability(
  capability: Capability,
  request?: Request,
): Promise<AuthContext & { activeMembership: AuthMembership }> {
  const context = await requireAuthenticatedUser(request);
  const membership = requireActiveMembership(context);
  requireCapabilityForRole(membership.role, capability);
  return { ...context, activeMembership: membership };
}

export function roleCapabilities(role: OrganizationRole): readonly Capability[] {
  return capabilitiesForRole(role);
}

export async function revokeSession(rawToken: string): Promise<void> {
  const { prisma } = await import("../db/prisma");
  await prisma.authSession.updateMany({
    where: { tokenHash: hashOpaqueToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
