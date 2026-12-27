import { prisma } from "@/shared/lib/db/prisma";
import { procurementErrorResponse, procurementJson, requireProcurementActor, boundedLimit, oneOf } from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = ["DRAFT", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;

export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const rawStatus = url.searchParams.get("status");
    const status = rawStatus ? oneOf(rawStatus, statuses, "status") : undefined;
    const requests = await prisma.procurementRequest.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        ...(status ? { status } : {}),
      },
      select: {
        id: true, orderId: true, cycleNumber: true, status: true, createdAt: true, updatedAt: true,
        order: { select: { number: true, processingStatus: true, paymentStatus: true, currency: true } },
        _count: { select: { items: true, supplierPurchaseOrders: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: boundedLimit(url.searchParams.get("limit")),
    });
    return procurementJson({ requests });
  } catch (error) {
    return procurementErrorResponse(error, "List procurement requests");
  }
}
