import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { clearSessionCookie, requireAuthenticatedUser } from "@/shared/lib/auth/session";
import { prisma } from "@/shared/lib/db/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const context = await requireAuthenticatedUser();
    await prisma.$transaction(async (tx) => {
      await tx.authSession.updateMany({
        where: { userId: context.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.securityAuditEvent.create({
        data: {
          eventType: "AUTH_ALL_SESSIONS_REVOKED",
          actorUserId: context.userId,
          organizationId: context.activeOrganizationId,
        },
      });
    });
    await clearSessionCookie();
    return NextResponse.json({ authenticated: false, sessionsRevoked: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
