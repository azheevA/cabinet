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

export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const rawRequestId = url.searchParams.get("procurementRequestId");
    const procurementRequestId = rawRequestId ? requiredId(rawRequestId, "procurementRequestId") : undefined;
    if (procurementRequestId) {
      const requestRecord = await prisma.procurementRequest.findFirst({
        where: { id: procurementRequestId, organizationId: actor.activeMembership.organizationId },
        select: { id: true },
      });
      if (!requestRecord) return procurementJson({ message: "Закупочный цикл не найден" }, 404);
    }
    const purchaseOrders = await prisma.supplierPurchaseOrder.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        ...(procurementRequestId ? { procurementRequestId } : {}),
      },
      select: {
        id: true, procurementRequestId: true, orderNumber: true, status: true,
        currency: true, supplierName: true, supplierInn: true, supplierKpp: true,
        supplierAddress: true, supplierEmail: true, supplierPhone: true,
        supplierReference: true, totalKopecks: true, createdAt: true, updatedAt: true,
        procurementRequest: { select: { id: true, orderId: true, cycleNumber: true, order: { select: { number: true } } } },
        items: {
          select: {
            id: true, position: true, clientName: true, productName: true, supplierSku: true,
            quantity: true, unit: true, unitPriceKopecks: true, lineTotalKopecks: true,
            shippingEta: true, offerRevisionNumber: true,
          },
          orderBy: { position: "asc" },
        },
        _count: { select: { receipts: true, events: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: boundedLimit(url.searchParams.get("limit")),
    });
    return procurementJson({
      purchaseOrders: purchaseOrders.map((order) => ({
        ...order,
        totalKopecks: order.totalKopecks.toString(),
        items: order.items.map((item) => ({ ...item, lineTotalKopecks: item.lineTotalKopecks.toString() })),
      })),
    });
  } catch (error) {
    return procurementErrorResponse(error, "List supplier purchase orders");
  }
}
