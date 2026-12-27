import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { requireAuthenticatedUser } from "@/shared/lib/auth/session";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const context = await requireAuthenticatedUser();
    const sessions = await prisma.authSession.findMany({
      where: { userId: context.userId },
      select: {
        id: true,
        activeOrganizationId: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
        revokedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return NextResponse.json({
      sessions: sessions.map((session) => ({
        ...session,
        current: session.id === context.sessionId,
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
