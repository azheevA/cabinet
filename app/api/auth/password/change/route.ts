import { NextResponse } from "next/server";
import { assertSameOrigin, readJsonObject } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireAuthenticatedUser, setSessionCookie } from "@/shared/lib/auth/session";
import { changeOwnPassword } from "@/shared/lib/auth/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const context = await requireAuthenticatedUser();
    const body = await readJsonObject(request);
    const result = await changeOwnPassword({
      context,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
    await setSessionCookie(result.rawToken, result.expiresAt);
    return NextResponse.json({ changed: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Password change failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
