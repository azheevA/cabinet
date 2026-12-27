import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  optionalDate,
  optionalText,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, route: { params: Promise<{ receiptId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const { receiptId: rawId } = await route.params;
    const receiptId = requiredId(rawId, "receiptId");
    const receipt = await prisma.supplierReceipt.findFirst({
      where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
      select: {
        id: true, receiptNumber: true, supplierPurchaseOrderId: true, supplierDocumentNumber: true,
        status: true, receivedAt: true, postedAt: true, note: true, createdAt: true, updatedAt: true,
        items: {
          select: {
            id: true, supplierPurchaseOrderItemId: true, expectedQuantity: true,
            receivedQuantity: true, acceptedQuantity: true, rejectedQuantity: true, conditionNote: true,
            discrepancies: {
              select: { id: true, kind: true, quantity: true, description: true, status: true, resolutionNote: true, resolvedAt: true },
            },
          },
        },
      },
    });
    if (!receipt) return procurementJson({ message: "Поступление не найдено" }, 404);
    return procurementJson({ receipt });
  } catch (error) {
    return procurementErrorResponse(error, "Read supplier receipt");
  }
}

export async function PATCH(request: Request, route: { params: Promise<{ receiptId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { receiptId: rawId } = await route.params;
    const receiptId = requiredId(rawId, "receiptId");
    const body = await readProcurementBody(request, ["supplierDocumentNumber", "receivedAt", "note"]);
    const data: { supplierDocumentNumber?: string | null; receivedAt?: Date; note?: string | null } = {};
    if (body.supplierDocumentNumber !== undefined) data.supplierDocumentNumber = optionalText(body.supplierDocumentNumber, "supplierDocumentNumber", 120) ?? null;
    if (body.receivedAt !== undefined) data.receivedAt = optionalDate(body.receivedAt, "receivedAt");
    if (body.note !== undefined) data.note = optionalText(body.note, "note", 2000) ?? null;
    if (Object.keys(data).length === 0) {
      return procurementJson({ message: "Не указаны поля для изменения", code: "EMPTY_UPDATE" }, 400);
    }

    const receipt = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const current = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, status: true, supplierPurchaseOrderId: true },
      });
      if (!current) return null;
      if (current.status !== "DRAFT") return "NOT_DRAFT" as const;
      const updated = await tx.supplierReceipt.updateMany({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId, status: "DRAFT" },
        data,
      });
      if (updated.count !== 1) return "NOT_DRAFT" as const;
      const result = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, receiptNumber: true, supplierDocumentNumber: true, receivedAt: true, note: true, updatedAt: true },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_RECEIPT_DRAFT_UPDATED", {
        receiptId, purchaseOrderId: current.supplierPurchaseOrderId, changedFields: Object.keys(data),
      });
      return result;
    });
    if (receipt === null) return procurementJson({ message: "Поступление не найдено" }, 404);
    if (receipt === "NOT_DRAFT") return procurementJson({ message: "Изменять можно только черновик поступления", code: "RECEIPT_NOT_DRAFT" }, 409);
    return procurementJson({ receipt });
  } catch (error) {
    return procurementErrorResponse(error, "Update supplier receipt draft");
  }
}
