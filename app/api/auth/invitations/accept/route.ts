import { NextResponse } from "next/server";
import { assertSameOrigin, readJsonObject } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { getCurrentAuthContext, setSessionCookie } from "@/shared/lib/auth/session";
import { issueInvitationSession } from "@/shared/lib/auth/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await readJsonObject(request);
    if (typeof body.token !== "string") {
      return NextResponse.json({ message: "Приглашение недействительно или устарело" }, { status: 400 });
    }
    const existingContext = await getCurrentAuthContext();
    const result = await issueInvitationSession({
      token: body.token,
      name: body.name,
      password: body.password,
      existingContext,
    });
    if (result.rawToken && result.expiresAt) {
      await setSessionCookie(result.rawToken, result.expiresAt);
    }
    return NextResponse.json({
      accepted: true,
      organizationId: result.organizationId,
      authenticated: Boolean(result.rawToken || existingContext),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Invitation acceptance failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
