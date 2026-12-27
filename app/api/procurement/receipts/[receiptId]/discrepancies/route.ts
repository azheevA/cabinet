import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  newCorrelationId,
  positiveInteger,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
  requiredText,
  oneOf,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const kinds = ["SHORTAGE", "DAMAGE", "QUALITY", "WRONG_ITEM", "OTHER"] as const;

export async function GET(request: Request, route: { params: Promise<{ receiptId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const { receiptId: rawId } = await route.params;
    const receiptId = requiredId(rawId, "receiptId");
    const receipt = await prisma.supplierReceipt.findFirst({
      where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
      select: { id: true },
    });
    if (!receipt) return procurementJson({ message: "Поступление не найдено" }, 404);
    const discrepancies = await prisma.supplierDiscrepancy.findMany({
      where: { supplierReceiptId: receiptId, organizationId: actor.activeMembership.organizationId },
      select: {
        id: true, supplierReceiptItemId: true, kind: true, quantity: true,
        description: true, status: true, resolutionNote: true, resolvedAt: true, createdAt: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return procurementJson({ discrepancies });
  } catch (error) {
    return procurementErrorResponse(error, "List supplier discrepancies");
  }
}

export async function POST(request: Request, route: { params: Promise<{ receiptId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { receiptId: rawId } = await route.params;
    const receiptId = requiredId(rawId, "receiptId");
    const body = await readProcurementBody(request, ["supplierReceiptItemId", "kind", "quantity", "description"]);
    const supplierReceiptItemId = requiredId(body.supplierReceiptItemId, "supplierReceiptItemId");
    const kind = oneOf(body.kind, kinds, "kind");
    const quantity = positiveInteger(body.quantity, "quantity");
    const description = requiredText(body.description, "description", 2000);

    const discrepancy = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const receipt = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, supplierPurchaseOrderId: true, status: true },
      });
      if (!receipt) return null;
      if (receipt.status !== "DRAFT") return "NOT_DRAFT" as const;
      const receiptItem = await tx.supplierReceiptItem.findFirst({
        where: {
          id: supplierReceiptItemId,
          supplierReceiptId: receiptId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          organizationId: actor.activeMembership.organizationId,
        },
        select: { id: true },
      });
      if (!receiptItem) return null;
      const correlationId = newCorrelationId();
      await tx.$queryRaw<Array<{ actor: string; reason: string; correlation: string }>>`
        SELECT
          set_config('buyer_cabinet.actor_reference', ${actor.userId}, true) AS actor,
          set_config('buyer_cabinet.event_reason', ${description}, true) AS reason,
          set_config('buyer_cabinet.correlation_id', ${correlationId}, true) AS correlation
      `;
      const created = await tx.supplierDiscrepancy.create({
        data: {
          organizationId: actor.activeMembership.organizationId,
          supplierReceiptId: receiptId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          supplierReceiptItemId,
          kind,
          quantity,
          description,
        },
        select: {
          id: true, supplierReceiptId: true, supplierPurchaseOrderId: true,
          supplierReceiptItemId: true, kind: true, quantity: true, description: true, status: true, createdAt: true,
        },
      });
      await tx.securityAuditEvent.create({
        data: {
          eventType: "SUPPLIER_DISCREPANCY_RECORDED",
          actorUserId: actor.userId,
          organizationId: actor.activeMembership.organizationId,
          metadata: { discrepancyId: created.id, receiptId, kind, quantity, correlationId },
        },
      });
      await tx.$queryRaw<Array<{ actor: string; reason: string; correlation: string }>>`
        SELECT
          set_config('buyer_cabinet.actor_reference', '', true) AS actor,
          set_config('buyer_cabinet.event_reason', '', true) AS reason,
          set_config('buyer_cabinet.correlation_id', '', true) AS correlation
      `;
      return created;
    });
    if (discrepancy === null) return procurementJson({ message: "Поступление или строка поступления не найдены" }, 404);
    if (discrepancy === "NOT_DRAFT") return procurementJson({ message: "Расхождения можно фиксировать только в черновике поступления", code: "RECEIPT_NOT_DRAFT" }, 409);
    return procurementJson({ discrepancy }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Record supplier discrepancy");
  }
}
