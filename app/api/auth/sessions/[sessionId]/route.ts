import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import { AuthError, toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { clearSessionCookie, requireAuthenticatedUser } from "@/shared/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  routeContext: { params: Promise<{ sessionId: string }> },
) {
  try {
    assertSameOrigin(request);
    const context = await requireAuthenticatedUser();
    const { sessionId } = await routeContext.params;
    await prisma.$transaction(async (tx) => {
      const result = await tx.authSession.updateMany({
        where: { id: sessionId, userId: context.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count !== 1) throw new AuthError("Активная сессия не найдена", 404, "SESSION_NOT_FOUND");
      await tx.securityAuditEvent.create({
        data: {
          eventType: "AUTH_SESSION_REVOKED",
          actorUserId: context.userId,
          organizationId: context.activeOrganizationId,
          metadata: { sessionId },
        },
      });
    });
    if (sessionId === context.sessionId) await clearSessionCookie();
    return NextResponse.json({ revoked: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const response = toAuthErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status, headers: { "Cache-Control": "no-store" } });
  }
}
