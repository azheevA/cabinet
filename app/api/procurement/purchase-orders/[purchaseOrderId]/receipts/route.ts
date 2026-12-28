import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  newCorrelationId,
  nonNegativeInteger,
  optionalDate,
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

type ReceiptCreateRow = {
  receiptId: string;
  receiptNumber: string;
  receiptStatus: "DRAFT" | "POSTED" | "VOIDED";
  created: boolean;
};

export async function GET(request: Request, route: { params: Promise<{ purchaseOrderId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const { purchaseOrderId: rawId } = await route.params;
    const purchaseOrderId = requiredId(rawId, "purchaseOrderId");
    const purchaseOrder = await prisma.supplierPurchaseOrder.findFirst({
      where: { id: purchaseOrderId, organizationId: actor.activeMembership.organizationId },
      select: { id: true },
    });
    if (!purchaseOrder) return procurementJson({ message: "Заказ поставщику не найден" }, 404);
    const receipts = await prisma.supplierReceipt.findMany({
      where: { supplierPurchaseOrderId: purchaseOrderId, organizationId: actor.activeMembership.organizationId },
      select: {
        id: true, receiptNumber: true, supplierDocumentNumber: true, status: true,
        receivedAt: true, postedAt: true, note: true, createdAt: true,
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
      orderBy: [{ receivedAt: "desc" }, { id: "asc" }],
    });
    return procurementJson({ receipts });
  } catch (error) {
    return procurementErrorResponse(error, "List supplier receipts");
  }
}

export async function POST(request: Request, route: { params: Promise<{ purchaseOrderId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { purchaseOrderId: rawId } = await route.params;
    const purchaseOrderId = requiredId(rawId, "purchaseOrderId");
    const body = await readProcurementBody(request, [
      "idempotencyKey", "supplierDocumentNumber", "receivedAt", "note", "items",
    ]);
    const idempotencyKey = requiredText(body.idempotencyKey, "idempotencyKey", 160);
    const supplierDocumentNumber = optionalText(body.supplierDocumentNumber, "supplierDocumentNumber", 120) ?? null;
    const receivedAt = optionalDate(body.receivedAt, "receivedAt") ?? new Date();
    const note = optionalText(body.note, "note", 2000) ?? null;
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) {
      return procurementJson({ message: "Добавьте от одной до 100 строк поступления", code: "INVALID_ITEMS" }, 400);
    }

    const parsedItems = body.items.map((rawItem, index) => {
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
        throw new Error(`INVALID_RECEIPT_ITEM_${index}`);
      }
      const item = rawItem as Record<string, unknown>;
      const allowed = new Set(["supplierPurchaseOrderItemId", "receivedQuantity", "acceptedQuantity", "rejectedQuantity", "conditionNote"]);
      for (const key of Object.keys(item)) {
        if (!allowed.has(key)) throw new Error(`INVALID_RECEIPT_ITEM_FIELD_${key}`);
      }
      const supplierPurchaseOrderItemId = requiredId(item.supplierPurchaseOrderItemId, `items[${index}].supplierPurchaseOrderItemId`);
      const receivedQuantity = nonNegativeInteger(item.receivedQuantity, `items[${index}].receivedQuantity`);
      const acceptedQuantity = nonNegativeInteger(item.acceptedQuantity, `items[${index}].acceptedQuantity`);
      const rejectedQuantity = nonNegativeInteger(item.rejectedQuantity, `items[${index}].rejectedQuantity`);
      if (acceptedQuantity + rejectedQuantity !== receivedQuantity) {
        throw new Error(`INVALID_RECEIPT_ITEM_BALANCE_${index}`);
      }
      const conditionNote = optionalText(item.conditionNote, `items[${index}].conditionNote`, 1000) ?? null;
      return { supplierPurchaseOrderItemId, receivedQuantity, acceptedQuantity, rejectedQuantity, conditionNote };
    });
    if (new Set(parsedItems.map((item) => item.supplierPurchaseOrderItemId)).size !== parsedItems.length) {
      return procurementJson({ message: "Строки заказа не должны повторяться", code: "DUPLICATE_RECEIPT_ITEM" }, 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const organizationId = actor.activeMembership.organizationId;
      const replayReceipt = async (existing: { supplierPurchaseOrderId: string }) => {
        if (existing.supplierPurchaseOrderId !== purchaseOrderId) return "KEY_CONFLICT" as const;
        const correlationId = newCorrelationId();
        const rows = await tx.$queryRaw<ReceiptCreateRow[]>`
          SELECT * FROM "create_supplier_receipt"(
            ${organizationId}, ${purchaseOrderId}, ${idempotencyKey},
            ${supplierDocumentNumber}, ${receivedAt}::timestamp, ${note}, ${actor.userId}, ${correlationId}
          )
        `;
        const replay = rows[0];
        if (!replay) throw new Error("RECEIPT_CREATE_RETURNED_NO_ROW");
        await writeProcurementAudit(tx, actor, "SUPPLIER_RECEIPT_CREATE_REPLAYED", {
          receiptId: replay.receiptId, receiptNumber: replay.receiptNumber, purchaseOrderId,
          lineCount: 0, correlationId,
        });
        return replay;
      };
      const existingReceipt = await tx.supplierReceipt.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
        select: { supplierPurchaseOrderId: true },
      });

      // A retry must replay the original result even after that receipt has been
      // posted and the remaining quantity on the purchase order has changed.
      if (existingReceipt) return replayReceipt(existingReceipt);

      // Serialize outstanding-quantity snapshots with receipt posting and other
      // receipt creation for the same purchase order. After waiting for this
      // lock, recheck idempotency: an identical concurrent request may have won
      // the lock and committed while this transaction was waiting.
      const purchaseOrderRows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status" FROM "SupplierPurchaseOrder"
         WHERE "id" = ${purchaseOrderId} AND "organizationId" = ${organizationId}
         FOR UPDATE
      `;
      if (purchaseOrderRows.length !== 1) return null;
      const concurrentReplay = await tx.supplierReceipt.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
        select: { supplierPurchaseOrderId: true },
      });
      if (concurrentReplay) return replayReceipt(concurrentReplay);
      if (!["ACKNOWLEDGED", "PARTIALLY_FULFILLED"].includes(purchaseOrderRows[0].status)) {
        return "PO_NOT_RECEIVABLE" as const;
      }
      const orderItems = await tx.supplierPurchaseOrderItem.findMany({
        where: {
          organizationId,
          supplierPurchaseOrderId: purchaseOrderId,
          id: { in: parsedItems.map((item) => item.supplierPurchaseOrderItemId) },
        },
        select: { id: true, quantity: true },
      });
      if (orderItems.length !== parsedItems.length) return null;
      const itemById = new Map(orderItems.map((item) => [item.id, item]));
      const previousPostedItems = await tx.supplierReceiptItem.findMany({
        where: {
          organizationId,
          supplierPurchaseOrderId: purchaseOrderId,
          supplierPurchaseOrderItemId: { in: parsedItems.map((item) => item.supplierPurchaseOrderItemId) },
          receipt: { is: { status: "POSTED" } },
        },
        select: { supplierPurchaseOrderItemId: true, receivedQuantity: true },
      });
      const previouslyReceived = new Map<string, number>();
      for (const previous of previousPostedItems) {
        previouslyReceived.set(
          previous.supplierPurchaseOrderItemId,
          (previouslyReceived.get(previous.supplierPurchaseOrderItemId) ?? 0) + previous.receivedQuantity,
        );
      }
      const draftReservations = await tx.supplierReceiptItem.findMany({
        where: {
          organizationId,
          supplierPurchaseOrderId: purchaseOrderId,
          supplierPurchaseOrderItemId: { in: parsedItems.map((item) => item.supplierPurchaseOrderItemId) },
          receipt: { is: { status: "DRAFT" } },
        },
        select: { supplierPurchaseOrderItemId: true },
      });
      if (draftReservations.length > 0) {
        throw new Error("RECEIPT_LINE_RESERVED_BY_DRAFT");
      }

      const outstandingByItem = new Map<string, number>();
      for (const item of parsedItems) {
        const orderItem = itemById.get(item.supplierPurchaseOrderItemId);
        if (!orderItem) return null;
        const outstanding = orderItem.quantity - (previouslyReceived.get(item.supplierPurchaseOrderItemId) ?? 0);
        if (outstanding <= 0) throw new Error("PURCHASE_ORDER_ITEM_ALREADY_FULFILLED");
        if (item.receivedQuantity > outstanding) {
          throw new Error("RECEIVED_QUANTITY_EXCEEDS_EXPECTED");
        }
        outstandingByItem.set(item.supplierPurchaseOrderItemId, outstanding);
      }

      const correlationId = newCorrelationId();
      const rows = await tx.$queryRaw<ReceiptCreateRow[]>`
        SELECT * FROM "create_supplier_receipt"(
          ${organizationId}, ${purchaseOrderId}, ${idempotencyKey},
          ${supplierDocumentNumber}, ${receivedAt}::timestamp, ${note}, ${actor.userId}, ${correlationId}
        )
      `;
      const receipt = rows[0];
      if (!receipt) throw new Error("RECEIPT_CREATE_RETURNED_NO_ROW");
      if (receipt.created) {
        await tx.supplierReceiptItem.createMany({
          data: parsedItems.map((item) => ({
            organizationId,
            supplierReceiptId: receipt.receiptId,
            supplierPurchaseOrderId: purchaseOrderId,
            supplierPurchaseOrderItemId: item.supplierPurchaseOrderItemId,
            expectedQuantity: outstandingByItem.get(item.supplierPurchaseOrderItemId)!,
            receivedQuantity: item.receivedQuantity,
            acceptedQuantity: item.acceptedQuantity,
            rejectedQuantity: item.rejectedQuantity,
            conditionNote: item.conditionNote,
          })),
        });
      }
      await writeProcurementAudit(tx, actor, receipt.created ? "SUPPLIER_RECEIPT_CREATED" : "SUPPLIER_RECEIPT_CREATE_REPLAYED", {
        receiptId: receipt.receiptId, receiptNumber: receipt.receiptNumber, purchaseOrderId,
        lineCount: receipt.created ? parsedItems.length : 0, correlationId,
      });
      return receipt;
    });
    if (!result) return procurementJson({ message: "Заказ поставщику или одна из его строк не найдены" }, 404);
    if (result === "KEY_CONFLICT") {
      return procurementJson({ message: "Ключ идемпотентности уже использован для другого заказа", code: "IDEMPOTENCY_KEY_CONFLICT" }, 409);
    }
    if (result === "PO_NOT_RECEIVABLE") {
      return procurementJson({ message: "Поступление возможно только по подтверждённому или частично исполненному заказу", code: "PURCHASE_ORDER_NOT_RECEIVABLE" }, 409);
    }
    return procurementJson({ receipt: result }, result.created ? 201 : 200);
  } catch (error) {
    if (error instanceof Error && /^(INVALID_RECEIPT_ITEM_|INVALID_RECEIPT_ITEM_FIELD_|INVALID_RECEIPT_ITEM_BALANCE_)/.test(error.message)) {
      return procurementJson({ message: "Некорректная строка поступления", code: "INVALID_RECEIPT_ITEM" }, 400);
    }
    if (error instanceof Error && error.message === "RECEIVED_QUANTITY_EXCEEDS_EXPECTED") {
      return procurementJson({ message: "Полученное количество превышает оставшееся количество по заказу", code: "RECEIVED_QUANTITY_EXCEEDS_EXPECTED" }, 400);
    }
    if (error instanceof Error && error.message === "PURCHASE_ORDER_ITEM_ALREADY_FULFILLED") {
      return procurementJson({ message: "По выбранной строке заказа больше нет ожидаемого количества", code: "PURCHASE_ORDER_ITEM_ALREADY_FULFILLED" }, 409);
    }
    if (error instanceof Error && error.message === "RECEIPT_LINE_RESERVED_BY_DRAFT") {
      return procurementJson({ message: "Эта строка уже включена в другой черновик поступления. Проведите или аннулируйте его перед созданием нового.", code: "RECEIPT_LINE_RESERVED_BY_DRAFT" }, 409);
    }
    return procurementErrorResponse(error, "Create supplier receipt");
  }
}
