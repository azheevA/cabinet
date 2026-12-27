import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireCapability } from "@/shared/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const context = await requireCapability("manage_members");
    const memberships = await prisma.organizationMembership.findMany({
      where: { organizationId: context.activeMembership.organizationId },
      include: { user: { select: { id: true, email: true, name: true, status: true } } },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({
      memberships: memberships.map((membership) => ({
        id: membership.id,
        user: membership.user,
        role: membership.role,
        status: membership.status,
        createdAt: membership.createdAt.toISOString(),
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
