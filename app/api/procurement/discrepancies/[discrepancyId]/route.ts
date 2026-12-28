import { AuthError } from "@/shared/lib/auth/errors";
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
  oneOf,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resolutionStatuses = ["RESOLVED", "WAIVED"] as const;

export async function PATCH(request: Request, route: { params: Promise<{ discrepancyId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { discrepancyId: rawId } = await route.params;
    const discrepancyId = requiredId(rawId, "discrepancyId");
    const body = await readProcurementBody(request, ["status", "resolutionNote"]);
    const status = oneOf(body.status, resolutionStatuses, "status");
    const resolutionNote = requiredText(body.resolutionNote, "resolutionNote", 2000);

    const discrepancy = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const current = await tx.supplierDiscrepancy.findFirst({
        where: { id: discrepancyId, organizationId: actor.activeMembership.organizationId },
        select: {
          id: true, status: true, supplierReceiptId: true, supplierPurchaseOrderId: true,
          receiptItem: { select: { receipt: { select: { status: true } } } },
        },
      });
      if (!current) return null;
      if (current.status !== "OPEN") throw new AuthError("Расхождение уже обработано", 409, "DISCREPANCY_ALREADY_RESOLVED");
      if (current.receiptItem.receipt.status !== "POSTED") {
        throw new AuthError("Расхождение можно обработать только после проведения поступления", 409, "RECEIPT_NOT_POSTED");
      }
      const correlationId = newCorrelationId();
      await tx.$queryRaw<Array<{ actor: string; reason: string; correlation: string }>>`
        SELECT
          set_config('buyer_cabinet.actor_reference', ${actor.userId}, true) AS actor,
          set_config('buyer_cabinet.event_reason', ${resolutionNote}, true) AS reason,
          set_config('buyer_cabinet.correlation_id', ${correlationId}, true) AS correlation
      `;
      const updated = await tx.supplierDiscrepancy.updateMany({
        where: { id: discrepancyId, organizationId: actor.activeMembership.organizationId, status: "OPEN" },
        data: { status, resolutionNote, resolvedAt: new Date() },
      });
      if (updated.count !== 1) {
        throw new AuthError("Расхождение уже обработано", 409, "DISCREPANCY_ALREADY_RESOLVED");
      }
      const result = await tx.supplierDiscrepancy.findFirst({
        where: { id: discrepancyId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, kind: true, quantity: true, status: true, resolutionNote: true, resolvedAt: true },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_DISCREPANCY_RESOLVED", {
        discrepancyId, receiptId: current.supplierReceiptId, purchaseOrderId: current.supplierPurchaseOrderId,
        status, resolutionNote, correlationId,
      });
      await tx.$queryRaw<Array<{ actor: string; reason: string; correlation: string }>>`
        SELECT
          set_config('buyer_cabinet.actor_reference', '', true) AS actor,
          set_config('buyer_cabinet.event_reason', '', true) AS reason,
          set_config('buyer_cabinet.correlation_id', '', true) AS correlation
      `;
      return result;
    });
    if (!discrepancy) return procurementJson({ message: "Расхождение не найдено" }, 404);
    return procurementJson({ discrepancy });
  } catch (error) {
    return procurementErrorResponse(error, "Resolve supplier discrepancy");
  }
}

export async function DELETE(request: Request, route: { params: Promise<{ discrepancyId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_receipts");
    const { discrepancyId: rawId } = await route.params;
    const discrepancyId = requiredId(rawId, "discrepancyId");

    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_receipts", { write: true });
      const current = await tx.supplierDiscrepancy.findFirst({
        where: { id: discrepancyId, organizationId: actor.activeMembership.organizationId },
        select: {
          id: true,
          kind: true,
          quantity: true,
          supplierReceiptId: true,
          supplierPurchaseOrderId: true,
          receiptItem: { select: { receipt: { select: { status: true } } } },
        },
      });
      if (!current) return null;
      if (current.receiptItem.receipt.status !== "DRAFT") return "NOT_DRAFT" as const;

      const deleted = await tx.supplierDiscrepancy.deleteMany({
        where: {
          id: discrepancyId,
          organizationId: actor.activeMembership.organizationId,
          supplierReceiptId: current.supplierReceiptId,
        },
      });
      if (deleted.count !== 1) return null;
      await writeProcurementAudit(tx, actor, "SUPPLIER_DISCREPANCY_REMOVED_FROM_DRAFT", {
        discrepancyId,
        receiptId: current.supplierReceiptId,
        purchaseOrderId: current.supplierPurchaseOrderId,
        kind: current.kind,
        quantity: current.quantity,
      });
      return { discrepancyId };
    });

    if (result === null) return procurementJson({ message: "Расхождение не найдено" }, 404);
    if (result === "NOT_DRAFT") {
      return procurementJson({ message: "Расхождение можно удалить только до проведения поступления", code: "RECEIPT_NOT_DRAFT" }, 409);
    }
    return procurementJson({ deleted: true, discrepancyId: result.discrepancyId });
  } catch (error) {
    return procurementErrorResponse(error, "Remove discrepancy from supplier receipt draft");
  }
}
