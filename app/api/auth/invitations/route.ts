import { NextResponse } from "next/server";
import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin, readJsonObject } from "@/shared/lib/auth/csrf";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";
import { requireCapability } from "@/shared/lib/auth/session";
import { createOrganizationInvitation, ensureRole } from "@/shared/lib/auth/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export async function GET() {
  try {
    const context = await requireCapability("manage_members");
    const invitations = await prisma.organizationInvitation.findMany({
      where: { organizationId: context.activeMembership.organizationId },
      select: {
        id: true,
        email: true,
        role: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ invitations }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const context = await requireCapability("manage_members");
    const body = await readJsonObject(request);
    const invitation = await createOrganizationInvitation({
      email: body.email,
      role: ensureRole(body.role),
      context,
    });
    const invitationPath = `/invite/accept#token=${encodeURIComponent(invitation.token)}`;

    // Until an email sender is configured, the invitation secret is returned once
    // to the authorized inviter. The client adds its current trusted origin;
    // never derive a bearer link host from an untrusted request Host header.
    // Never log this response or persist the raw token.
    return NextResponse.json({
      expiresAt: invitation.expiresAt.toISOString(),
      invitationPath,
      delivery: "manual",
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Organization invitation creation failed", error);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  }
}
