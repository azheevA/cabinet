import { NextResponse } from "next/server";
import { getOrderByNumber } from "@/entities/order/api/get-order";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ number: string }> }) {
  void _request;
  const { number } = await context.params;

  try {
    const order = await getOrderByNumber(number);
    if (!order) {
      return NextResponse.json({ message: "Заявка не найдена" }, { status: 404 });
    }

    return NextResponse.json(order, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("Failed to load buyer order", error);
    return NextResponse.json(
      { message: "Не удалось загрузить заявку. Проверьте конфигурацию сервера." },
      { status: 500 }
    );
  }
}
