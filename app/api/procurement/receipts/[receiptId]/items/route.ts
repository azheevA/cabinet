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

export async function POST(request: Request, route: { params: Promise<{ receiptId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { receiptId: rawId } = await route.params;
    const receiptId = requiredId(rawId, "receiptId");
    const body = await readProcurementBody(request, [
      "supplierPurchaseOrderItemId", "receivedQuantity", "acceptedQuantity", "rejectedQuantity", "conditionNote",
    ]);
    const supplierPurchaseOrderItemId = requiredId(body.supplierPurchaseOrderItemId, "supplierPurchaseOrderItemId");
    const receivedQuantity = nonNegativeInteger(body.receivedQuantity, "receivedQuantity");
    const acceptedQuantity = nonNegativeInteger(body.acceptedQuantity, "acceptedQuantity");
    const rejectedQuantity = nonNegativeInteger(body.rejectedQuantity, "rejectedQuantity");
    const conditionNote = optionalText(body.conditionNote, "conditionNote", 1000) ?? null;
    if (acceptedQuantity + rejectedQuantity !== receivedQuantity) {
      return procurementJson({ message: "Принятое и отклонённое количество должно равняться полученному", code: "RECEIPT_QUANTITY_MISMATCH" }, 400);
    }

    const item = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const receipt = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, supplierPurchaseOrderId: true, status: true },
      });
      if (!receipt) return null;
      if (receipt.status !== "DRAFT") return "NOT_DRAFT" as const;
      const purchaseOrderItem = await tx.supplierPurchaseOrderItem.findFirst({
        where: {
          id: supplierPurchaseOrderItemId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          organizationId: actor.activeMembership.organizationId,
        },
        select: { id: true, quantity: true },
      });
      if (!purchaseOrderItem) return null;
      if (receivedQuantity > purchaseOrderItem.quantity) return "EXCEEDS_EXPECTED" as const;
      const created = await tx.supplierReceiptItem.create({
        data: {
          organizationId: actor.activeMembership.organizationId,
          supplierReceiptId: receiptId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          supplierPurchaseOrderItemId,
          expectedQuantity: purchaseOrderItem.quantity,
          receivedQuantity, acceptedQuantity, rejectedQuantity, conditionNote,
        },
        select: {
          id: true, supplierReceiptId: true, supplierPurchaseOrderItemId: true,
          expectedQuantity: true, receivedQuantity: true, acceptedQuantity: true, rejectedQuantity: true,
          conditionNote: true, createdAt: true,
        },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_RECEIPT_ITEM_ADDED", {
        receiptId, receiptItemId: created.id, supplierPurchaseOrderItemId,
      });
      return created;
    });
    if (item === null) return procurementJson({ message: "Поступление или строка заказа не найдены" }, 404);
    if (item === "NOT_DRAFT") return procurementJson({ message: "Добавлять строки можно только в черновик поступления", code: "RECEIPT_NOT_DRAFT" }, 409);
    if (item === "EXCEEDS_EXPECTED") return procurementJson({ message: "Полученное количество превышает количество в заказе", code: "RECEIVED_QUANTITY_EXCEEDS_EXPECTED" }, 400);
    return procurementJson({ item }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Add supplier receipt item");
  }
}
