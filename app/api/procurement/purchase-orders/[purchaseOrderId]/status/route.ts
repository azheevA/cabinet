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
  oneOf,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = ["ISSUED", "ACKNOWLEDGED", "CANCELLED"] as const;

export async function POST(request: Request, route: { params: Promise<{ purchaseOrderId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_purchase_orders");
    const { purchaseOrderId: rawId } = await route.params;
    const purchaseOrderId = requiredId(rawId, "purchaseOrderId");
    const body = await readProcurementBody(request, ["status", "reason"]);
    const status = oneOf(body.status, statuses, "status");
    const reason = optionalText(body.reason, "reason", 1000) ?? null;
    if (status === "CANCELLED" && !reason) {
      return procurementJson({ message: "Для отмены заказа укажите причину", code: "REASON_REQUIRED" }, 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_purchase_orders", { write: true });
      const current = await tx.supplierPurchaseOrder.findFirst({
        where: { id: purchaseOrderId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, status: true },
      });
      if (!current) return null;
      await tx.$queryRaw<Array<{ actor: string }>>`
        SELECT set_config('buyer_cabinet.actor_reference', ${actor.userId}, true) AS actor
      `;
      const correlationId = newCorrelationId();
      const transitioned = await tx.$queryRaw<Array<{ purchaseOrderId: string; orderNumber: string; status: string }>>`
        SELECT * FROM "transition_supplier_purchase_order"(
          ${actor.activeMembership.organizationId},
          ${purchaseOrderId},
          ${status}::"SupplierPurchaseOrderStatus",
          ${actor.userId},
          ${reason},
          ${correlationId}
        )
      `;
      await tx.securityAuditEvent.create({
        data: {
          eventType: "SUPPLIER_PURCHASE_ORDER_STATUS_TRANSITION_REQUESTED",
          actorUserId: actor.userId,
          organizationId: actor.activeMembership.organizationId,
          metadata: { purchaseOrderId, fromStatus: current.status, requestedStatus: status, reason, correlationId },
        },
      });
      await tx.$queryRaw<Array<{ actor: string }>>`
        SELECT set_config('buyer_cabinet.actor_reference', '', true) AS actor
      `;
      return transitioned[0] ?? null;
    });
    if (!result) return procurementJson({ message: "Заказ поставщику не найден" }, 404);
    return procurementJson({ purchaseOrder: result });
  } catch (error) {
    return procurementErrorResponse(error, "Transition supplier purchase order");
  }
}
