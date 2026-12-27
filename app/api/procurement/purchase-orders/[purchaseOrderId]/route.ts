import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  newCorrelationId,
  optionalText,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
  requiredText,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, route: { params: Promise<{ purchaseOrderId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const { purchaseOrderId: rawId } = await route.params;
    const purchaseOrderId = requiredId(rawId, "purchaseOrderId");
    const order = await prisma.supplierPurchaseOrder.findFirst({
      where: { id: purchaseOrderId, organizationId: actor.activeMembership.organizationId },
      select: {
        id: true, procurementRequestId: true, orderNumber: true, status: true,
        currency: true, supplierId: true, supplierName: true, supplierInn: true, supplierKpp: true,
        supplierAddress: true, supplierEmail: true, supplierPhone: true, supplierReference: true,
        totalKopecks: true, createdAt: true, updatedAt: true,
        procurementRequest: { select: { id: true, orderId: true, cycleNumber: true, order: { select: { number: true } } } },
        items: {
          select: {
            id: true, position: true, clientName: true, productName: true, supplierSku: true,
            quantity: true, unit: true, unitPriceKopecks: true, lineTotalKopecks: true,
            shippingEta: true, offerRevisionNumber: true, offerRevisionCreatedAt: true,
          },
          orderBy: { position: "asc" },
        },
        receipts: {
          where: { organizationId: actor.activeMembership.organizationId },
          select: { id: true, receiptNumber: true, supplierDocumentNumber: true, status: true, receivedAt: true, postedAt: true },
          orderBy: { receivedAt: "desc" },
        },
      },
    });
    if (!order) return procurementJson({ message: "Заказ поставщику не найден" }, 404);
    return procurementJson({ purchaseOrder: {
      ...order,
      totalKopecks: order.totalKopecks.toString(),
      items: order.items.map((item) => ({ ...item, lineTotalKopecks: item.lineTotalKopecks.toString() })),
    } });
  } catch (error) {
    return procurementErrorResponse(error, "Read supplier purchase order");
  }
}

export async function PATCH(request: Request, route: { params: Promise<{ purchaseOrderId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_purchase_orders");
    const { purchaseOrderId: rawId } = await route.params;
    const purchaseOrderId = requiredId(rawId, "purchaseOrderId");
    const body = await readProcurementBody(request, ["supplierReference", "reason"]);
    const supplierReference = requiredText(body.supplierReference, "supplierReference", 120);
    const reason = optionalText(body.reason, "reason", 1000) ?? null;

    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_purchase_orders", { write: true });
      const current = await tx.supplierPurchaseOrder.findFirst({
        where: { id: purchaseOrderId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, supplierReference: true, orderNumber: true },
      });
      if (!current) return null;
      if (current.supplierReference !== null) return "ALREADY_RECORDED" as const;
      const correlationId = newCorrelationId();
      await tx.$queryRaw<Array<{ actor: string; reason: string; correlation: string }>>`
        SELECT
          set_config('buyer_cabinet.actor_reference', ${actor.userId}, true) AS actor,
          set_config('buyer_cabinet.event_reason', ${reason ?? ""}, true) AS reason,
          set_config('buyer_cabinet.correlation_id', ${correlationId}, true) AS correlation
      `;
      const updated = await tx.supplierPurchaseOrder.updateMany({
        where: {
          id: purchaseOrderId,
          organizationId: actor.activeMembership.organizationId,
          supplierReference: null,
        },
        data: { supplierReference },
      });
      if (updated.count !== 1) return "ALREADY_RECORDED" as const;
      await writeProcurementAudit(tx, actor, "SUPPLIER_PURCHASE_ORDER_REFERENCE_RECORDED", {
        purchaseOrderId, orderNumber: current.orderNumber, correlationId,
      });
      await tx.$queryRaw<Array<{ actor: string; reason: string; correlation: string }>>`
        SELECT
          set_config('buyer_cabinet.actor_reference', '', true) AS actor,
          set_config('buyer_cabinet.event_reason', '', true) AS reason,
          set_config('buyer_cabinet.correlation_id', '', true) AS correlation
      `;
      return { purchaseOrderId, supplierReference };
    });
    if (result === null) return procurementJson({ message: "Заказ поставщику не найден" }, 404);
    if (result === "ALREADY_RECORDED") return procurementJson({ message: "Номер поставщика уже записан и не может быть заменён", code: "SUPPLIER_REFERENCE_IMMUTABLE" }, 409);
    return procurementJson({ purchaseOrder: result });
  } catch (error) {
    return procurementErrorResponse(error, "Record supplier purchase order reference");
  }
}
