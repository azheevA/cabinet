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
    const reason = optionalText(body.reason, "reason", 1000) ?? null;

    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const receipt = await tx.supplierReceipt.findFirst({
        where: { id: receiptId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, receiptNumber: true, supplierPurchaseOrderId: true, status: true },
      });
      if (!receipt) return null;
      if (receipt.status === "VOIDED") return "NOT_DRAFT" as const;
      const correlationId = newCorrelationId();
      const posted = await tx.$queryRaw<Array<{
        receiptId: string; receiptNumber: string; receiptStatus: string; purchaseOrderStatus: string;
      }>>`
        SELECT * FROM "post_supplier_receipt"(
          ${actor.activeMembership.organizationId}, ${receiptId}, ${actor.userId}, ${reason}, ${correlationId}
        )
      `;
      await writeProcurementAudit(tx, actor, receipt.status === "POSTED" ? "SUPPLIER_RECEIPT_POST_REPLAYED" : "SUPPLIER_RECEIPT_POSTED", {
        receiptId, receiptNumber: receipt.receiptNumber,
        purchaseOrderId: receipt.supplierPurchaseOrderId, correlationId,
      });
      return posted[0] ?? null;
    });
    if (result === null) return procurementJson({ message: "Поступление не найдено" }, 404);
    if (result === "NOT_DRAFT") return procurementJson({ message: "Аннулированное поступление нельзя провести", code: "RECEIPT_NOT_DRAFT" }, 409);
    return procurementJson({ receipt: result });
  } catch (error) {
    return procurementErrorResponse(error, "Post supplier receipt");
  }
}
