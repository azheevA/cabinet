import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  procurementErrorResponse,
  procurementJson,
  requireProcurementActor,
  requiredId,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, route: { params: Promise<{ allocationId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "allocate_procurement");
    const { allocationId: rawId } = await route.params;
    const allocationId = requiredId(rawId, "allocationId");
    const deleted = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "allocate_procurement", { write: true });
      const allocation = await tx.procurementAllocation.findFirst({
        where: { id: allocationId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, procurementRequestItemId: true, supplierOfferId: true, quantity: true },
      });
      if (!allocation) return false;
      const removed = await tx.procurementAllocation.deleteMany({
        where: { id: allocationId, organizationId: actor.activeMembership.organizationId },
      });
      if (removed.count !== 1) return false;
      await writeProcurementAudit(tx, actor, "PROCUREMENT_ALLOCATION_REMOVED", {
        allocationId, procurementRequestItemId: allocation.procurementRequestItemId,
        supplierOfferId: allocation.supplierOfferId, quantity: allocation.quantity,
      });
      return true;
    });
    if (!deleted) return procurementJson({ message: "Распределение не найдено" }, 404);
    return procurementJson({ deleted: true });
  } catch (error) {
    return procurementErrorResponse(error, "Delete procurement allocation");
  }
}
