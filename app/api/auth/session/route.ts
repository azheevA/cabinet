import { NextResponse } from "next/server";
import { getCurrentAuthContext, roleCapabilities } from "@/shared/lib/auth/session";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const context = await getCurrentAuthContext(request);
    if (!context) {
      return NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });
    }

    return NextResponse.json({
      authenticated: true,
      user: { id: context.userId, email: context.email, name: context.name },
      memberships: context.memberships,
      activeOrganizationId: context.activeOrganizationId,
      activeMembership: context.activeMembership,
      capabilities: context.activeMembership ? roleCapabilities(context.activeMembership.role) : [],
      expiresAt: context.expiresAt.toISOString(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Authentication session read failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
