import { prisma } from "@/shared/lib/db/prisma";
import {
  procurementErrorResponse,
  procurementJson,
  requireProcurementActor,
  requiredId,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, route: { params: Promise<{ requestId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const { requestId: rawId } = await route.params;
    const requestId = requiredId(rawId, "requestId");
    const procurementRequest = await prisma.procurementRequest.findFirst({
      where: { id: requestId, organizationId: actor.activeMembership.organizationId },
      select: {
        id: true, orderId: true, cycleNumber: true, status: true, createdAt: true, updatedAt: true,
        order: { select: { number: true, currency: true, processingStatus: true, paymentStatus: true } },
        items: {
          orderBy: { position: "asc" },
          select: {
            id: true, position: true, sourceOrderItemId: true, clientName: true,
            requestedQuantity: true, unit: true,
            supplierOffers: {
              where: { organizationId: actor.activeMembership.organizationId },
              orderBy: { createdAt: "desc" },
              select: {
                id: true, supplierId: true, status: true, createdAt: true,
                supplier: { select: { id: true, name: true } },
                revisions: {
                  orderBy: { revisionNumber: "desc" },
                  take: 1,
                  select: {
                    id: true, revisionNumber: true, productName: true, supplierSku: true,
                    unitPriceKopecks: true, availableQuantity: true, minOrderQuantity: true,
                    shippingEta: true, validityDays: true, compatibility: true, createdAt: true,
                  },
                },
                allocations: {
                  where: { organizationId: actor.activeMembership.organizationId },
                  select: { id: true, quantity: true, offerRevisionId: true },
                },
              },
            },
          },
        },
      },
    });
    if (!procurementRequest) return procurementJson({ message: "Закупочный цикл не найден" }, 404);
    return procurementJson({ procurementRequest });
  } catch (error) {
    return procurementErrorResponse(error, "Read procurement request");
  }
}
