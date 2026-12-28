import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import { prisma } from "@/shared/lib/db/prisma";
import {
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
} from "@/shared/lib/procurement/api";
import {
  classifyOrderImport,
  createOrderImportIdentityKey,
  parseOrderImportRows,
} from "@/features/persistent-procurement/lib/order-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMPORT_BODY_BYTES = 8 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "import_source_orders");
    const body = await readProcurementBody(request, ["rows"], MAX_IMPORT_BODY_BYTES);
    const parsed = parseOrderImportRows(body.rows);
    if (parsed.issues.length > 0) {
      return procurementJson({ preview: {
        sourceRowCount: parsed.sourceRowCount,
        orders: [],
        issues: parsed.issues,
        newOrderCount: 0,
        duplicateOrderCount: 0,
        conflictCount: 0,
        canImport: false,
      } });
    }

    const organizationId = actor.activeMembership.organizationId;
    const externalIdentityKeys = parsed.orders.map((order) => createOrderImportIdentityKey(organizationId, order.externalId));
    const orderNumbers = parsed.orders.map((order) => order.number);
    const existingOrders = parsed.orders.length === 0 ? [] : await prisma.order.findMany({
      where: {
        OR: [
          { externalIdentityKey: { in: externalIdentityKeys } },
          { number: { in: orderNumbers } },
        ],
      },
      select: {
        number: true,
        organizationId: true,
        externalSource: true,
        externalId: true,
        externalPayloadHash: true,
      },
    });
    const decisions = classifyOrderImport(parsed.orders, existingOrders, organizationId);
    const newOrderCount = decisions.filter((decision) => decision.status === "NEW").length;
    const duplicateOrderCount = decisions.filter((decision) => decision.status === "ALREADY_IMPORTED").length;
    const conflictCount = decisions.filter((decision) => decision.status === "CONFLICT").length;

    return procurementJson({ preview: {
      sourceRowCount: parsed.sourceRowCount,
      orders: decisions,
      issues: [],
      newOrderCount,
      duplicateOrderCount,
      conflictCount,
      canImport: conflictCount === 0 && newOrderCount > 0,
    } });
  } catch (error) {
    return procurementErrorResponse(error, "Preview source order import");
  }
}
