import { prisma } from "@/shared/lib/db/prisma";
import {
  boundedLimit,
  procurementErrorResponse,
  procurementJson,
  requireProcurementActor,
  oneOf,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = ["OPEN", "RESOLVED", "WAIVED"] as const;

export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const rawStatus = url.searchParams.get("status");
    const status = rawStatus ? oneOf(rawStatus, statuses, "status") : undefined;
    const discrepancies = await prisma.supplierDiscrepancy.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        ...(status ? { status } : {}),
      },
      select: {
        id: true, supplierReceiptId: true, supplierPurchaseOrderId: true,
        supplierReceiptItemId: true, kind: true, quantity: true, description: true,
        status: true, resolutionNote: true, resolvedAt: true, createdAt: true,
        receiptItem: {
          select: {
            id: true,
            receipt: { select: { receiptNumber: true, status: true } },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: boundedLimit(url.searchParams.get("limit")),
    });
    return procurementJson({ discrepancies });
  } catch (error) {
    return procurementErrorResponse(error, "List supplier discrepancies");
  }
}
