import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import { AuthError, toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireCapability } from "@/shared/lib/auth/session";
import { requireCapabilityForRole } from "@/shared/lib/auth/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ invitationId: string }> },
) {
  try {
    assertSameOrigin(request);
    const auth = await requireCapability("manage_members");
    const { invitationId } = await context.params;
    await prisma.$transaction(async (tx) => {
      const organizationId = auth.activeMembership.organizationId;
      await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
      const actorMembership = await tx.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId, userId: auth.userId } },
        select: { role: true, status: true },
      });
      if (!actorMembership || actorMembership.status !== "ACTIVE") {
        throw new AuthError("Нет активного доступа к организации", 403, "ORGANIZATION_ACCESS_DENIED");
      }
      requireCapabilityForRole(actorMembership.role, "manage_members");

      const updated = await tx.organizationInvitation.updateMany({
        where: {
          id: invitationId,
          organizationId,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { revokedAt: new Date() },
      });
      if (updated.count !== 1) {
        throw new AuthError("Активное приглашение не найдено", 404, "INVITATION_NOT_FOUND");
      }
      await tx.securityAuditEvent.create({
        data: {
          eventType: "ORGANIZATION_INVITATION_REVOKED",
          actorUserId: auth.userId,
          organizationId,
          metadata: { invitationId },
        },
      });
    });
    return NextResponse.json({ revoked: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
