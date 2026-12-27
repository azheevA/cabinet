import { NextResponse } from "next/server";
import { getOrderByNumber } from "@/entities/order/api/get-order";
import { getCurrentAuthContext, requireActiveMembership } from "@/shared/lib/auth/session";
import { requireCapabilityForRole } from "@/shared/lib/auth/policy";
import { toAuthErrorResponse } from "@/shared/lib/auth/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DEMO_ORDER_NUMBER = "853933";

export async function GET(request: Request, context: { params: Promise<{ number: string }> }) {
  const { number } = await context.params;

  try {
    const auth = await getCurrentAuthContext(request);
    let order;
    if (auth) {
      const membership = requireActiveMembership(auth);
      requireCapabilityForRole(membership.role, "view_orders");
      order = await getOrderByNumber(number, { organizationId: membership.organizationId });
      if (!order && number === DEMO_ORDER_NUMBER) {
        // The known training order remains public/read-only, even for signed-in users
        // whose active organization does not own it.
        order = await getOrderByNumber(number);
      }
    } else {
      // The public surface is deliberately limited to the known read-only demo order.
      if (number !== DEMO_ORDER_NUMBER) {
        return NextResponse.json({ message: "Заявка не найдена" }, { status: 404 });
      }
      order = await getOrderByNumber(number);
    }

    if (!order) {
      return NextResponse.json({ message: "Заявка не найдена" }, { status: 404 });
    }

    return NextResponse.json(order, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const result = toAuthErrorResponse(error);
    if (result.status >= 500) console.error("Failed to load buyer order", error);
    return NextResponse.json(
      result.status === 500
        ? { message: "Не удалось загрузить заявку. Проверьте конфигурацию сервера." }
        : result.body,
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
