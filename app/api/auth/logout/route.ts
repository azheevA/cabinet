import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { clearSessionCookie, getAuthContextFromToken } from "@/shared/lib/auth/session";
import { hashOpaqueToken } from "@/shared/lib/auth/tokens";
import { SESSION_COOKIE_NAME } from "@/shared/lib/auth/constants";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { prisma } from "@/shared/lib/db/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      const context = await getAuthContextFromToken(token);
      await prisma.$transaction(async (tx) => {
        await tx.authSession.updateMany({
          where: { tokenHash: hashOpaqueToken(token), revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (context) {
          await tx.securityAuditEvent.create({
            data: {
              eventType: "AUTH_LOGOUT",
              actorUserId: context.userId,
              organizationId: context.activeOrganizationId,
            },
          });
        }
      });
    }
    await clearSessionCookie();
    return NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
