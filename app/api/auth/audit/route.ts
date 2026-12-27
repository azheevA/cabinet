import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireCapability } from "@/shared/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const context = await requireCapability("view_audit_log");
    const events = await prisma.securityAuditEvent.findMany({
      where: { organizationId: context.activeMembership.organizationId },
      select: {
        id: true,
        eventType: true,
        metadata: true,
        createdAt: true,
        actorUser: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    return NextResponse.json({ events }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Security audit lookup failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
