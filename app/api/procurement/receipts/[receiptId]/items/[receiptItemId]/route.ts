import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  nonNegativeInteger,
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

export async function PATCH(request: Request, route: { params: Promise<{ receiptId: string; receiptItemId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { receiptId: rawReceiptId, receiptItemId: rawItemId } = await route.params;
    const receiptId = requiredId(rawReceiptId, "receiptId");
    const receiptItemId = requiredId(rawItemId, "receiptItemId");
    const body = await readProcurementBody(request, ["receivedQuantity", "acceptedQuantity", "rejectedQuantity", "conditionNote"]);
    const data: { receivedQuantity?: number; acceptedQuantity?: number; rejectedQuantity?: number; conditionNote?: string | null } = {};
    if (body.receivedQuantity !== undefined) data.receivedQuantity = nonNegativeInteger(body.receivedQuantity, "receivedQuantity");
    if (body.acceptedQuantity !== undefined) data.acceptedQuantity = nonNegativeInteger(body.acceptedQuantity, "acceptedQuantity");
    if (body.rejectedQuantity !== undefined) data.rejectedQuantity = nonNegativeInteger(body.rejectedQuantity, "rejectedQuantity");
    if (body.conditionNote !== undefined) data.conditionNote = optionalText(body.conditionNote, "conditionNote", 1000) ?? null;
    if (Object.keys(data).length === 0) return procurementJson({ message: "Не указаны поля для изменения", code: "EMPTY_UPDATE" }, 400);

    const item = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const receipt = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, status: true },
      });
      if (!receipt) return null;
      if (receipt.status !== "DRAFT") return "NOT_DRAFT" as const;
      const current = await tx.supplierReceiptItem.findFirst({
        where: { id: receiptItemId, supplierReceiptId: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, supplierPurchaseOrderItemId: true, expectedQuantity: true, receivedQuantity: true, acceptedQuantity: true, rejectedQuantity: true },
      });
      if (!current) return null;
      const nextReceived = data.receivedQuantity ?? current.receivedQuantity;
      const nextAccepted = data.acceptedQuantity ?? current.acceptedQuantity;
      const nextRejected = data.rejectedQuantity ?? current.rejectedQuantity;
      if (nextAccepted + nextRejected !== nextReceived) return "QUANTITY_MISMATCH" as const;
      if (nextReceived > current.expectedQuantity) return "EXCEEDS_EXPECTED" as const;
      const updated = await tx.supplierReceiptItem.updateMany({
        where: { id: receiptItemId, supplierReceiptId: receiptId, organizationId: actor.activeMembership.organizationId },
        data,
      });
      if (updated.count !== 1) return null;
      const result = await tx.supplierReceiptItem.findFirst({
        where: { id: receiptItemId, supplierReceiptId: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, receivedQuantity: true, acceptedQuantity: true, rejectedQuantity: true, conditionNote: true, expectedQuantity: true },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_RECEIPT_ITEM_UPDATED", { receiptId, receiptItemId });
      return result;
    });
    if (item === null) return procurementJson({ message: "Строка поступления не найдена" }, 404);
    if (item === "NOT_DRAFT") return procurementJson({ message: "Изменять строки можно только в черновике поступления", code: "RECEIPT_NOT_DRAFT" }, 409);
    if (item === "QUANTITY_MISMATCH") return procurementJson({ message: "Принятое и отклонённое количество должно равняться полученному", code: "RECEIPT_QUANTITY_MISMATCH" }, 400);
    if (item === "EXCEEDS_EXPECTED") return procurementJson({ message: "Полученное количество превышает количество в заказе", code: "RECEIVED_QUANTITY_EXCEEDS_EXPECTED" }, 400);
    return procurementJson({ item });
  } catch (error) {
    return procurementErrorResponse(error, "Update supplier receipt item");
  }
}

export async function DELETE(request: Request, route: { params: Promise<{ receiptId: string; receiptItemId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { receiptId: rawReceiptId, receiptItemId: rawItemId } = await route.params;
    const receiptId = requiredId(rawReceiptId, "receiptId");
    const receiptItemId = requiredId(rawItemId, "receiptItemId");
    const removed = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const receipt = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId, status: "DRAFT" },
        select: { id: true },
      });
      if (!receipt) return false;
      const result = await tx.supplierReceiptItem.deleteMany({
        where: { id: receiptItemId, supplierReceiptId: receiptId, organizationId: actor.activeMembership.organizationId },
      });
      if (result.count !== 1) return false;
      await writeProcurementAudit(tx, actor, "SUPPLIER_RECEIPT_ITEM_REMOVED", { receiptId, receiptItemId });
      return true;
    });
    if (!removed) return procurementJson({ message: "Строка поступления не найдена или поступление не является черновиком" }, 404);
    return procurementJson({ deleted: true });
  } catch (error) {
    return procurementErrorResponse(error, "Delete supplier receipt item");
  }
}
