import { prisma } from "@/shared/lib/db/prisma";
import {
  boundedLimit,
  procurementErrorResponse,
  procurementJson,
  requireProcurementActor,
  requiredId,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, route: { params: Promise<{ purchaseOrderId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_audit_log");
    const { purchaseOrderId: rawId } = await route.params;
    const purchaseOrderId = requiredId(rawId, "purchaseOrderId");
    const purchaseOrder = await prisma.supplierPurchaseOrder.findFirst({
      where: { id: purchaseOrderId, organizationId: actor.activeMembership.organizationId },
      select: { id: true },
    });
    if (!purchaseOrder) return procurementJson({ message: "Заказ поставщику не найден" }, 404);
    const events = await prisma.supplierPurchaseOrderEvent.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        supplierPurchaseOrderId: purchaseOrderId,
      },
      select: {
        id: true, eventType: true, fromStatus: true, toStatus: true,
        actorReference: true, reason: true, correlationId: true, metadata: true, occurredAt: true,
      },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take: boundedLimit(new URL(request.url).searchParams.get("limit"), 100, 100),
    });
    return procurementJson({ events });
  } catch (error) {
    return procurementErrorResponse(error, "List supplier purchase order events");
  }
}
