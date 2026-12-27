import "server-only";
import type { AuthContext } from "@/shared/lib/auth/session";
import { prisma } from "@/shared/lib/db/prisma";
import { requireCapability } from "@/shared/lib/auth/session";
import { lockProcurementActor } from "@/shared/lib/procurement/api";

export interface GeneratedSupplierPurchaseOrder {
  purchaseOrderId: string;
  orderNumber: string;
  supplierId: string;
  // Decimal string keeps PostgreSQL BIGINT values safe for JSON/API boundaries.
  totalKopecks: string;
}

type AuthorizedProcurementContext = AuthContext & {
  activeMembership: NonNullable<AuthContext["activeMembership"]>;
};

/**
 * Atomically creates one supplier purchase order per supplier for a fully
 * allocated procurement cycle. The PostgreSQL function owns locking,
 * idempotency and immutable line snapshots.
 *
 * Tenant context is taken only from a verified server-side session. When a
 * context is supplied by a route handler it must have been resolved through
 * requireCapability in that same request; the helper still enforces capability
 * when called without an explicit context.
 */
export async function generateSupplierPurchaseOrders(input: {
  procurementRequestId: string;
  context?: AuthorizedProcurementContext;
}): Promise<GeneratedSupplierPurchaseOrder[]> {
  const procurementRequestId = input.procurementRequestId.trim();
  if (!procurementRequestId) throw new TypeError("procurementRequestId is required");

  const context = input.context ?? await requireCapability("manage_purchase_orders");
  const organizationId = context.activeMembership.organizationId;

  return prisma.$transaction(async (tx) => {
    await lockProcurementActor(tx, context, "manage_purchase_orders", { write: true });
    // The event trigger reads this transaction-local value. It is always the
    // authenticated session user, never a request body field.
    await tx.$queryRaw<Array<{ actor: string }>>`
      SELECT set_config('buyer_cabinet.actor_reference', ${context.userId}, true) AS actor
    `;
    const generated = await tx.$queryRaw<GeneratedSupplierPurchaseOrder[]>`
      SELECT
        "purchaseOrderId",
        "orderNumber",
        "supplierId",
        "totalKopecks"::TEXT AS "totalKopecks"
      FROM "generate_supplier_purchase_orders"(${organizationId}, ${procurementRequestId})
    `;
    await tx.securityAuditEvent.create({
      data: {
        eventType: "SUPPLIER_PURCHASE_ORDER_GENERATION_REQUESTED",
        actorUserId: context.userId,
        organizationId,
        metadata: {
          procurementRequestId,
          purchaseOrderIds: generated.map((item) => item.purchaseOrderId),
          returnedCount: generated.length,
        },
      },
    });
    await tx.$queryRaw<Array<{ actor: string }>>`
      SELECT set_config('buyer_cabinet.actor_reference', '', true) AS actor
    `;
    return generated;
  });
}
