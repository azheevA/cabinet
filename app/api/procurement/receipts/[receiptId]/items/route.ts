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
      const purchaseOrderRows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status" FROM "SupplierPurchaseOrder"
         WHERE "id" = ${receipt.supplierPurchaseOrderId}
           AND "organizationId" = ${actor.activeMembership.organizationId}
         FOR UPDATE
      `;
      if (purchaseOrderRows.length !== 1) return null;
      if (!["ACKNOWLEDGED", "PARTIALLY_FULFILLED"].includes(purchaseOrderRows[0].status)) {
        return "PO_NOT_RECEIVABLE" as const;
      }
      const purchaseOrderItem = await tx.supplierPurchaseOrderItem.findFirst({
        where: {
          id: supplierPurchaseOrderItemId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          organizationId: actor.activeMembership.organizationId,
        },
        select: { id: true, quantity: true },
      });
      if (!purchaseOrderItem) return null;
      const draftReservation = await tx.supplierReceiptItem.findFirst({
        where: {
          organizationId: actor.activeMembership.organizationId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          supplierPurchaseOrderItemId,
          supplierReceiptId: { not: receiptId },
          receipt: { is: { status: "DRAFT" } },
        },
        select: { id: true },
      });
      if (draftReservation) return "RESERVED_BY_OTHER_DRAFT" as const;
      const previousPostedItems = await tx.supplierReceiptItem.findMany({
        where: {
          organizationId: actor.activeMembership.organizationId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          supplierPurchaseOrderItemId,
          receipt: { is: { status: "POSTED" } },
        },
        select: { receivedQuantity: true },
      });
      const previouslyReceived = previousPostedItems.reduce((sum, item) => sum + item.receivedQuantity, 0);
      const expectedOutstanding = purchaseOrderItem.quantity - previouslyReceived;
      if (expectedOutstanding <= 0) return "ALREADY_FULFILLED" as const;
      if (receivedQuantity > expectedOutstanding) return "EXCEEDS_EXPECTED" as const;
      const created = await tx.supplierReceiptItem.create({
        data: {
          organizationId: actor.activeMembership.organizationId,
          supplierReceiptId: receiptId,
          supplierPurchaseOrderId: receipt.supplierPurchaseOrderId,
          supplierPurchaseOrderItemId,
          expectedQuantity: expectedOutstanding,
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
    if (item === "PO_NOT_RECEIVABLE") return procurementJson({ message: "Нельзя добавлять поступление к заказу в текущем статусе", code: "PURCHASE_ORDER_NOT_RECEIVABLE" }, 409);
    if (item === "RESERVED_BY_OTHER_DRAFT") return procurementJson({ message: "Эта строка уже зарезервирована другим черновиком поступления", code: "RECEIPT_LINE_RESERVED_BY_DRAFT" }, 409);
    if (item === "EXCEEDS_EXPECTED") return procurementJson({ message: "Полученное количество превышает оставшееся количество по заказу", code: "RECEIVED_QUANTITY_EXCEEDS_EXPECTED" }, 400);
    if (item === "ALREADY_FULFILLED") return procurementJson({ message: "По выбранной строке заказа больше нет ожидаемого количества", code: "PURCHASE_ORDER_ITEM_ALREADY_FULFILLED" }, 409);
    return procurementJson({ item }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Add supplier receipt item");
  }
}
