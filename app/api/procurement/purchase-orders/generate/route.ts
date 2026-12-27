import { generateSupplierPurchaseOrders } from "@/entities/procurement/api/generate-supplier-purchase-orders";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_purchase_orders");
    const body = await readProcurementBody(request, ["procurementRequestId"]);
    const procurementRequestId = requiredId(body.procurementRequestId, "procurementRequestId");
    const purchaseOrders = await generateSupplierPurchaseOrders({ procurementRequestId, context: actor });
    return procurementJson({ purchaseOrders });
  } catch (error) {
    return procurementErrorResponse(error, "Generate supplier purchase orders");
  }
}
