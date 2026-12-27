import { AuthError } from "@/shared/lib/auth/errors";
import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  nonNegativeInteger,
  optionalNonNegativeInteger,
  optionalPositiveInteger,
  optionalText,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
  requiredText,
  boundedLimit,
  oneOf,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const compatibilities = ["CONFIRMED", "REVIEW_REQUIRED"] as const;

function revisionData(body: Record<string, unknown>) {
  const productName = requiredText(body.productName, "productName", 300);
  const shippingEta = requiredText(body.shippingEta, "shippingEta", 200);
  const unitPriceKopecks = nonNegativeInteger(body.unitPriceKopecks, "unitPriceKopecks");
  const availableQuantity = optionalNonNegativeInteger(body.availableQuantity, "availableQuantity");
  const minOrderQuantity = optionalPositiveInteger(body.minOrderQuantity, "minOrderQuantity");
  const validityDays = optionalPositiveInteger(body.validityDays, "validityDays");
  const supplierSku = optionalText(body.supplierSku, "supplierSku", 120);
  const recommendation = optionalText(body.recommendation, "recommendation", 1000);
  const compatibility = body.compatibility === undefined
    ? "CONFIRMED"
    : oneOf(body.compatibility, compatibilities, "compatibility");
  return {
    productName,
    shippingEta,
    unitPriceKopecks,
    availableQuantity: availableQuantity ?? null,
    minOrderQuantity: minOrderQuantity ?? null,
    validityDays: validityDays ?? null,
    supplierSku: supplierSku ?? null,
    recommendation: recommendation ?? null,
    compatibility,
  };
}

export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const rawItemId = url.searchParams.get("procurementRequestItemId");
    const procurementRequestItemId = rawItemId ? requiredId(rawItemId, "procurementRequestItemId") : undefined;
    if (procurementRequestItemId) {
      const item = await prisma.procurementRequestItem.findFirst({
        where: { id: procurementRequestItemId, organizationId: actor.activeMembership.organizationId },
        select: { id: true },
      });
      if (!item) return procurementJson({ message: "Позиция закупки не найдена" }, 404);
    }
    const offers = await prisma.supplierOffer.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        ...(procurementRequestItemId ? { procurementRequestItemId } : {}),
      },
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
          select: { id: true, procurementRequestItemId: true, quantity: true, offerRevisionId: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: boundedLimit(url.searchParams.get("limit")),
    });
    return procurementJson({ offers });
  } catch (error) {
    return procurementErrorResponse(error, "List supplier offers");
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_offers");
    const body = await readProcurementBody(request, [
      "procurementRequestItemId", "supplierId", "productName", "supplierSku", "unitPriceKopecks",
      "availableQuantity", "minOrderQuantity", "shippingEta", "validityDays", "compatibility", "recommendation",
    ]);
    const procurementRequestItemId = requiredId(body.procurementRequestItemId, "procurementRequestItemId");
    const supplierId = requiredId(body.supplierId, "supplierId");
    const revision = revisionData(body);

    const offer = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_offers", { write: true });
      const item = await tx.procurementRequestItem.findFirst({
        where: { id: procurementRequestItemId, organizationId: actor.activeMembership.organizationId },
        select: { id: true, procurementRequest: { select: { id: true, status: true } } },
      });
      if (!item) return null;
      if (item.procurementRequest.status === "COMPLETED" || item.procurementRequest.status === "CANCELLED") {
        throw new AuthError("Закрытый закупочный цикл не принимает предложения", 409, "PROCUREMENT_REQUEST_CLOSED");
      }
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, organizationId: actor.activeMembership.organizationId },
        select: { id: true },
      });
      if (!supplier) return null;

      const created = await tx.supplierOffer.create({
        data: {
          organizationId: actor.activeMembership.organizationId,
          procurementRequestItemId,
          requestItemOrganizationId: actor.activeMembership.organizationId,
          supplierId,
          supplierOrganizationId: actor.activeMembership.organizationId,
          revisions: {
            create: {
              organizationId: actor.activeMembership.organizationId,
              revisionNumber: 1,
              ...revision,
            },
          },
        },
        select: { id: true, procurementRequestItemId: true, supplierId: true, status: true, createdAt: true },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_OFFER_CREATED", {
        offerId: created.id, procurementRequestItemId, supplierId,
      });
      return created;
    });
    if (!offer) return procurementJson({ message: "Позиция закупки или поставщик не найдены в активной организации" }, 404);
    return procurementJson({ offer }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Create supplier offer");
  }
}
