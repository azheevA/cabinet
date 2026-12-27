import { AuthError } from "@/shared/lib/auth/errors";
import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, route: { params: Promise<{ offerId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const { offerId: rawId } = await route.params;
    const offerId = requiredId(rawId, "offerId");
    const offer = await prisma.supplierOffer.findFirst({
      where: { id: offerId, organizationId: actor.activeMembership.organizationId },
      select: {
        id: true, procurementRequestItemId: true, supplierId: true, status: true, createdAt: true, updatedAt: true,
        supplier: { select: { id: true, name: true } },
        revisions: {
          orderBy: { revisionNumber: "desc" },
          select: {
            id: true, revisionNumber: true, productName: true, supplierSku: true,
            unitPriceKopecks: true, availableQuantity: true, minOrderQuantity: true,
            shippingEta: true, validityDays: true, compatibility: true, recommendation: true, createdAt: true,
          },
        },
        allocations: {
          where: { organizationId: actor.activeMembership.organizationId },
          select: { id: true, quantity: true, offerRevisionId: true, procurementRequestItemId: true },
        },
      },
    });
    if (!offer) return procurementJson({ message: "Предложение не найдено" }, 404);
    return procurementJson({ offer });
  } catch (error) {
    return procurementErrorResponse(error, "Read supplier offer");
  }
}

export async function PATCH(request: Request, route: { params: Promise<{ offerId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_offers");
    const { offerId: rawId } = await route.params;
    const offerId = requiredId(rawId, "offerId");
    const body = await readProcurementBody(request, ["status"]);
    if (body.status !== "WITHDRAWN") {
      return procurementJson({ message: "Разрешён только отзыв предложения", code: "INVALID_TRANSITION" }, 400);
    }
    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_offers", { write: true });
      // Allocation validation locks this same row. Taking it first makes the
      // allocation-vs-withdrawal decision deterministic.
      const lockedOffer = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "SupplierOffer"
        WHERE "id" = ${offerId}
          AND "organizationId" = ${actor.activeMembership.organizationId}
        FOR UPDATE
      `;
      if (lockedOffer.length !== 1) return false;
      const offer = await tx.supplierOffer.findFirst({
        where: { id: offerId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, status: true },
      });
      if (!offer) return false;
      if (offer.status === "WITHDRAWN") return true;
      if (offer.status !== "ACTIVE") {
        throw new AuthError("Предложение больше нельзя отозвать", 409, "OFFER_NOT_EDITABLE");
      }
      const allocationCount = await tx.procurementAllocation.count({
        where: { supplierOfferId: offerId, organizationId: actor.activeMembership.organizationId },
      });
      if (allocationCount > 0) {
        throw new AuthError("Сначала удалите распределение по этому предложению", 409, "OFFER_HAS_ALLOCATIONS");
      }
      const updated = await tx.supplierOffer.updateMany({
        where: { id: offerId, organizationId: actor.activeMembership.organizationId, status: "ACTIVE" },
        data: { status: "WITHDRAWN" },
      });
      if (updated.count !== 1) {
        throw new AuthError("Предложение больше нельзя отозвать", 409, "OFFER_NOT_EDITABLE");
      }
      await writeProcurementAudit(tx, actor, "SUPPLIER_OFFER_WITHDRAWN", { offerId });
      return true;
    });
    if (!result) return procurementJson({ message: "Предложение не найдено" }, 404);
    return procurementJson({ updated: true, status: "WITHDRAWN" });
  } catch (error) {
    return procurementErrorResponse(error, "Withdraw supplier offer");
  }
}
