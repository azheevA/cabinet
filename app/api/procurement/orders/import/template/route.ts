import { requireProcurementActor } from "@/shared/lib/procurement/api";
import { AuthError } from "@/shared/lib/auth/errors";
import { ORDER_IMPORT_HEADERS } from "@/features/persistent-procurement/lib/order-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireProcurementActor(request, "import_source_orders");
    const content = `\uFEFF${ORDER_IMPORT_HEADERS.join(";")}\r\n`;
    return new Response(content, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="buyer-cabinet-orders-template.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return Response.json({ message: error.message, code: error.code }, { status: error.status });
    }
    return Response.json({ message: "Не удалось подготовить шаблон импорта", code: "TEMPLATE_ERROR" }, { status: 500 });
  }
}
