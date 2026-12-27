import { NextResponse } from "next/server";
import { assertSameOrigin, readJsonObject } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireCapability } from "@/shared/lib/auth/session";
import { createPasswordReset, ensureUserId } from "@/shared/lib/auth/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const context = await requireCapability("manage_members");
    const body = await readJsonObject(request);
    const reset = await createPasswordReset({ userId: ensureUserId(body.userId), context });
    const resetPath = `/reset-password#token=${encodeURIComponent(reset.token)}`;
    return NextResponse.json({
      resetPath,
      expiresAt: reset.expiresAt.toISOString(),
      delivery: "manual",
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Password reset issuance failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
