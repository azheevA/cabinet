import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin, readJsonObject } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse, AuthError } from "@/shared/lib/auth/errors";
import { clearLoginRateLimit, createLoginRateLimitKeys, getLoginRateLimitDelay, recordLoginFailure } from "@/shared/lib/auth/rate-limit";
import { getClientIpKey, normalizeEmail } from "@/shared/lib/auth/tokens";
import { verifyPassword } from "@/shared/lib/auth/password";
import { createSession, roleCapabilities, setSessionCookie } from "@/shared/lib/auth/session";
import { writeSecurityAuditEvent } from "@/shared/lib/auth/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DUMMY_PASSWORD_HASH = "scrypt$32768$8$3$ABEiM0RVZneImaq7zN3u_w$ujvxjGAAnvhBSmEhYU7aKhqr6rh1ozCWaCuQcg-wmKnO_HV0hnggZwWGPinrCO9IXSj6m0Xl_yKJ9_VK1mFZ4w";

async function failedLoginResponse(rateKeys: ReturnType<typeof createLoginRateLimitKeys>) {
  await recordLoginFailure(rateKeys);
  await writeSecurityAuditEvent({
    eventType: "AUTH_LOGIN_FAILED",
    metadata: { rateLimitKey: rateKeys.email },
  });
  const retryAfter = await getLoginRateLimitDelay(rateKeys);
  if (retryAfter > 0) {
    return NextResponse.json(
      { message: "Слишком много попыток входа. Попробуйте позже.", code: "LOGIN_RATE_LIMITED" },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(retryAfter) } },
    );
  }
  return NextResponse.json(
    { message: "Email или пароль указаны неверно", code: "INVALID_CREDENTIALS" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await readJsonObject(request);
    const email = normalizeEmail(body.email);
    if (typeof body.password !== "string" || body.password.length > 128) {
      throw new AuthError("Email или пароль указаны неверно", 401, "INVALID_CREDENTIALS");
    }

    const rateKeys = createLoginRateLimitKeys(email, getClientIpKey(request));
    const blockedSeconds = await getLoginRateLimitDelay(rateKeys);
    if (blockedSeconds > 0) {
      return NextResponse.json(
        { message: "Слишком много попыток входа. Попробуйте позже.", code: "LOGIN_RATE_LIMITED" },
        { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(blockedSeconds) } },
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        passwordHash: true,
        status: true,
        memberships: {
          where: { status: "ACTIVE" },
          include: { organization: { select: { id: true, name: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    const passwordMatches = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);

    if (!user || user.status !== "ACTIVE" || !passwordMatches || user.memberships.length === 0) {
      return failedLoginResponse(rateKeys);
    }

    // Re-check active memberships while creating the session under the same
    // organization locks used by membership suspension. If all access was
    // revoked after the password lookup, no cookie/session is issued.
    const session = await createSession(user.id, { eventType: "AUTH_LOGIN_SUCCEEDED" });
    if (!session) return failedLoginResponse(rateKeys);

    await clearLoginRateLimit(rateKeys);
    await setSessionCookie(session.rawToken, session.expiresAt);

    return NextResponse.json({
      authenticated: true,
      user: { id: user.id, email: user.email, name: user.name },
      memberships: session.memberships,
      activeOrganizationId: session.activeOrganizationId,
      capabilities: session.activeMembership ? roleCapabilities(session.activeMembership.role) : [],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Authentication login failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
