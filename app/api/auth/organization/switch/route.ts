import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin, readJsonObject } from "@/shared/lib/auth/csrf";
import { AuthError, toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireAuthenticatedUser } from "@/shared/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const context = await requireAuthenticatedUser();
    const body = await readJsonObject(request);
    if (typeof body.organizationId !== "string") throw new AuthError("Некорректная организация");

    const selected = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${body.organizationId} FOR UPDATE`;
      const membership = await tx.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: body.organizationId as string,
            userId: context.userId,
          },
        },
        include: { organization: { select: { id: true, name: true } } },
      });
      if (!membership || membership.status !== "ACTIVE") {
        throw new AuthError("Нет активного доступа к этой организации", 403, "ORGANIZATION_ACCESS_DENIED");
      }

      const updated = await tx.authSession.updateMany({
        where: { id: context.sessionId, userId: context.userId, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { activeOrganizationId: membership.organizationId },
      });
      if (updated.count !== 1) throw new AuthError("Сессия истекла. Войдите повторно.", 401, "SESSION_EXPIRED");
      await tx.securityAuditEvent.create({
        data: {
          eventType: "ACTIVE_ORGANIZATION_CHANGED",
          actorUserId: context.userId,
          organizationId: membership.organizationId,
        },
      });
      return membership;
    });

    return NextResponse.json({
      activeOrganizationId: selected.organizationId,
      organizationName: selected.organization.name,
      role: selected.role,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
