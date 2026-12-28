import { prisma } from "@/shared/lib/db/prisma";
import {
  boundedLimit,
  procurementErrorResponse,
  procurementJson,
  requireProcurementActor,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lists source orders already ingested into the active organization.
 * Demo orders are not copied or exposed across tenants; the active membership
 * is the only source of organization scope.
 */
export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const orders = await prisma.order.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        organization: { isDemo: false },
        items: { some: {} },
      },
      select: {
        id: true,
        number: true,
        externalSource: true,
        externalId: true,
        sourceOrderDate: true,
        currency: true,
        processingStatus: true,
        paymentStatus: true,
        createdAt: true,
        _count: { select: { items: true } },
        procurementRequests: {
          orderBy: { cycleNumber: "desc" },
          take: 1,
          select: { id: true, cycleNumber: true, status: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: boundedLimit(url.searchParams.get("limit")),
    });

    return procurementJson({
      orders: orders.map(({ _count, procurementRequests, ...order }) => ({
        ...order,
        itemCount: _count.items,
        latestCycle: procurementRequests[0] ?? null,
      })),
    });
  } catch (error) {
    return procurementErrorResponse(error, "List procurement source orders");
  }
}
