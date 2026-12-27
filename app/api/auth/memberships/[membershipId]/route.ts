import { NextResponse } from "next/server";
import { assertSameOrigin, readJsonObject } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireCapability } from "@/shared/lib/auth/session";
import { ensureMembershipStatus, ensureRole, updateMembership } from "@/shared/lib/auth/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ membershipId: string }> },
) {
  try {
    assertSameOrigin(request);
    const auth = await requireCapability("manage_members");
    const { membershipId } = await context.params;
    const body = await readJsonObject(request);
    const update: Parameters<typeof updateMembership>[0] = {
      membershipId,
      context: auth,
    };
    if (body.role !== undefined) update.role = ensureRole(body.role);
    if (body.status !== undefined) update.status = ensureMembershipStatus(body.status);
    await updateMembership(update);
    return NextResponse.json({ updated: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Organization membership update failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
