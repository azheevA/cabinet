import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  newCorrelationId,
  requiredText,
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
    const body = await readProcurementBody(request, ["reason"]);
    const reason = requiredText(body.reason, "reason", 1000);

    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const receipt = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, receiptNumber: true, supplierPurchaseOrderId: true, status: true },
      });
      if (!receipt) return null;
      if (receipt.status === "POSTED") return "NOT_DRAFT" as const;
      const correlationId = newCorrelationId();
      const voided = await tx.$queryRaw<Array<{ receiptId: string; receiptNumber: string; receiptStatus: string }>>`
        SELECT * FROM "void_supplier_receipt"(
          ${actor.activeMembership.organizationId}, ${receiptId}, ${actor.userId}, ${reason}, ${correlationId}
        )
      `;
      if (receipt.status !== "VOIDED") {
        await writeProcurementAudit(tx, actor, "SUPPLIER_RECEIPT_VOIDED", {
          receiptId, receiptNumber: receipt.receiptNumber, purchaseOrderId: receipt.supplierPurchaseOrderId,
          reason, correlationId,
        });
      }
      return voided[0] ?? null;
    });
    if (result === null) return procurementJson({ message: "Поступление не найдено" }, 404);
    if (result === "NOT_DRAFT") return procurementJson({ message: "Проведённое поступление нельзя аннулировать", code: "RECEIPT_NOT_DRAFT" }, 409);
    return procurementJson({ receipt: result });
  } catch (error) {
    return procurementErrorResponse(error, "Void supplier receipt");
  }
}
