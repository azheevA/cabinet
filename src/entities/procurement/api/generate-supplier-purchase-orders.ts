import "server-only";
import { prisma } from "@/shared/lib/db/prisma";
import { requireCapability } from "@/shared/lib/auth/session";

export interface GeneratedSupplierPurchaseOrder {
  purchaseOrderId: string;
  orderNumber: string;
  supplierId: string;
  // Decimal string keeps PostgreSQL BIGINT values safe for JSON/API boundaries.
  totalKopecks: string;
}

/**
 * Atomically creates one supplier purchase order per supplier for a fully
 * allocated procurement cycle. The PostgreSQL function owns locking,
 * idempotency and immutable line snapshots.
 *
 * This function is server-only and is not exposed as a route. It derives the
 * tenant from the verified session and requires manage_purchase_orders.
 */
export async function generateSupplierPurchaseOrders(input: {
  procurementRequestId: string;
}): Promise<GeneratedSupplierPurchaseOrder[]> {
  const procurementRequestId = input.procurementRequestId.trim();
  if (!procurementRequestId) throw new TypeError("procurementRequestId is required");

  // Tenant context is derived from the verified server session, never from a caller-supplied organizationId.
  const context = await requireCapability("manage_purchase_orders");
  const organizationId = context.activeMembership.organizationId;

  return prisma.$queryRaw<GeneratedSupplierPurchaseOrder[]>`
    SELECT
      "purchaseOrderId",
      "orderNumber",
      "supplierId",
      "totalKopecks"::TEXT AS "totalKopecks"
    FROM "generate_supplier_purchase_orders"(${organizationId}, ${procurementRequestId})
  `;
}
