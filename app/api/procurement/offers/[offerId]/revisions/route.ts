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
  oneOf,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const compatibilities = ["CONFIRMED", "REVIEW_REQUIRED"] as const;

export async function POST(request: Request, route: { params: Promise<{ offerId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_offers");
    const { offerId: rawId } = await route.params;
    const offerId = requiredId(rawId, "offerId");
    const body = await readProcurementBody(request, [
      "productName", "supplierSku", "unitPriceKopecks", "availableQuantity", "minOrderQuantity",
      "shippingEta", "validityDays", "compatibility", "recommendation",
    ]);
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

    const revision = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_offers", { write: true });
      // Serialize revision-number allocation on the offer row. The database
      // trigger takes the same lock before validating the sequential number.
      const lockedOffer = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "SupplierOffer"
        WHERE "id" = ${offerId}
          AND "organizationId" = ${actor.activeMembership.organizationId}
        FOR UPDATE
      `;
      if (lockedOffer.length !== 1) return null;
      const offer = await tx.supplierOffer.findFirst({
        where: { id: offerId, organizationId: actor.activeMembership.organizationId },
        select: {
          id: true, status: true, procurementRequestItemId: true,
          procurementRequestItem: { select: { procurementRequest: { select: { status: true } } } },
        },
      });
      if (!offer) return null;
      if (offer.status !== "ACTIVE" || ["COMPLETED", "CANCELLED"].includes(offer.procurementRequestItem.procurementRequest.status)) {
        throw new AuthError("Нельзя изменять закрытое или отозванное предложение", 409, "OFFER_NOT_EDITABLE");
      }
      const latest = await tx.offerRevision.findFirst({
        where: { supplierOfferId: offerId, organizationId: actor.activeMembership.organizationId },
        orderBy: { revisionNumber: "desc" },
        select: { revisionNumber: true },
      });
      const created = await tx.offerRevision.create({
        data: {
          organizationId: actor.activeMembership.organizationId,
          supplierOfferId: offerId,
          supplierOfferOrganizationId: actor.activeMembership.organizationId,
          revisionNumber: (latest?.revisionNumber ?? 0) + 1,
          productName,
          shippingEta,
          unitPriceKopecks,
          availableQuantity: availableQuantity ?? null,
          minOrderQuantity: minOrderQuantity ?? null,
          validityDays: validityDays ?? null,
          supplierSku: supplierSku ?? null,
          recommendation: recommendation ?? null,
          compatibility,
        },
        select: {
          id: true, supplierOfferId: true, revisionNumber: true, productName: true,
          unitPriceKopecks: true, createdAt: true,
        },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_OFFER_REVISION_CREATED", {
        offerId, revisionId: created.id, revisionNumber: created.revisionNumber,
      });
      return created;
    });
    if (!revision) return procurementJson({ message: "Предложение не найдено" }, 404);
    return procurementJson({ revision }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Create supplier offer revision");
  }
}
