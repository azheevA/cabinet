import "server-only";
import type { Prisma } from "../db/generated/client";
import { prisma } from "../db/prisma";

export async function writeSecurityAuditEvent(input: {
  eventType: string;
  actorUserId?: string | null;
  organizationId?: string | null;
  metadata?: Prisma.InputJsonObject;
}): Promise<void> {
  await prisma.securityAuditEvent.create({
    data: {
      eventType: input.eventType,
      actorUserId: input.actorUserId ?? null,
      organizationId: input.organizationId ?? null,
      metadata: input.metadata ?? {},
    },
  });
}
