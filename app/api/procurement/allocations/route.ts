import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
  positiveInteger,
  boundedLimit,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const rawRequestId = url.searchParams.get("procurementRequestId");
    const procurementRequestId = rawRequestId ? requiredId(rawRequestId, "procurementRequestId") : undefined;
    if (procurementRequestId) {
      const requestRecord = await prisma.procurementRequest.findFirst({
        where: { id: procurementRequestId, organizationId: actor.activeMembership.organizationId },
        select: { id: true },
      });
      if (!requestRecord) return procurementJson({ message: "Закупочный цикл не найден" }, 404);
    }
    const allocations = await prisma.procurementAllocation.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        ...(procurementRequestId ? { supplierOffer: { procurementRequestItem: { procurementRequestId } } } : {}),
      },
      select: {
        id: true, procurementRequestItemId: true, supplierOfferId: true,
        offerRevisionId: true, quantity: true, createdAt: true, updatedAt: true,
        supplierOffer: {
          select: {
            id: true, status: true, supplier: { select: { id: true, name: true } },
            procurementRequestItem: { select: { id: true, position: true, clientName: true, requestedQuantity: true, unit: true } },
          },
        },
        offerRevision: {
          select: { id: true, revisionNumber: true, productName: true, unitPriceKopecks: true, shippingEta: true, compatibility: true },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: boundedLimit(url.searchParams.get("limit")),
    });
    return procurementJson({ allocations });
  } catch (error) {
    return procurementErrorResponse(error, "List procurement allocations");
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "allocate_procurement");
    const body = await readProcurementBody(request, [
      "procurementRequestItemId", "supplierOfferId", "offerRevisionId", "quantity",
    ]);
    const procurementRequestItemId = requiredId(body.procurementRequestItemId, "procurementRequestItemId");
    const supplierOfferId = requiredId(body.supplierOfferId, "supplierOfferId");
    const offerRevisionId = requiredId(body.offerRevisionId, "offerRevisionId");
    const quantity = positiveInteger(body.quantity, "quantity");

    const allocation = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "allocate_procurement", { write: true });
      const offer = await tx.supplierOffer.findFirst({
        where: {
          id: supplierOfferId,
          organizationId: actor.activeMembership.organizationId,
          procurementRequestItemId,
          status: "ACTIVE",
        },
        select: { id: true, procurementRequestItemId: true },
      });
      if (!offer) return null;
      const revision = await tx.offerRevision.findFirst({
        where: {
          id: offerRevisionId,
          supplierOfferId,
          organizationId: actor.activeMembership.organizationId,
        },
        select: { id: true, supplierOfferId: true },
      });
      if (!revision) return null;

      const created = await tx.procurementAllocation.create({
        data: {
          organizationId: actor.activeMembership.organizationId,
          procurementRequestItemId,
          supplierOfferId,
          supplierOfferItemId: procurementRequestItemId,
          supplierOfferOrganizationId: actor.activeMembership.organizationId,
          offerRevisionId,
          revisionSupplierOfferId: supplierOfferId,
          revisionOrganizationId: actor.activeMembership.organizationId,
          quantity,
        },
        select: {
          id: true, procurementRequestItemId: true, supplierOfferId: true,
          offerRevisionId: true, quantity: true, createdAt: true,
        },
      });
      await writeProcurementAudit(tx, actor, "PROCUREMENT_ALLOCATION_CREATED", {
        allocationId: created.id, procurementRequestItemId, supplierOfferId, offerRevisionId, quantity,
      });
      return created;
    });
    if (!allocation) return procurementJson({ message: "Предложение или редакция не найдены в активной организации" }, 404);
    return procurementJson({ allocation }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Create procurement allocation");
  }
}
