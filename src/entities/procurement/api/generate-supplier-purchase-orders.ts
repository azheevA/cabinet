import "server-only";
import { prisma } from "@/shared/lib/db/prisma";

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
 * This function is intentionally server-only and is not exposed as a route.
 * A future caller must authenticate the user and authorize organizationId
 * before invoking it.
 */
export async function generateSupplierPurchaseOrders(input: {
  organizationId: string;
  procurementRequestId: string;
}): Promise<GeneratedSupplierPurchaseOrder[]> {
  const organizationId = input.organizationId.trim();
  const procurementRequestId = input.procurementRequestId.trim();

  if (!organizationId || !procurementRequestId) {
    throw new TypeError("organizationId and procurementRequestId are required");
  }

  return prisma.$queryRaw<GeneratedSupplierPurchaseOrder[]>`
    SELECT
      "purchaseOrderId",
      "orderNumber",
      "supplierId",
      "totalKopecks"::TEXT AS "totalKopecks"
    FROM "generate_supplier_purchase_orders"(${organizationId}, ${procurementRequestId})
  `;
}
