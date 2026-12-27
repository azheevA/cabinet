import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  optionalText,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requiredId,
  requiredText,
  requireProcurementActor,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, route: { params: Promise<{ supplierId: string }> }) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const { supplierId: rawId } = await route.params;
    const supplierId = requiredId(rawId, "supplierId");
    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, organizationId: actor.activeMembership.organizationId },
      select: {
        id: true, name: true, inn: true, kpp: true, address: true,
        email: true, phone: true, createdAt: true, updatedAt: true,
      },
    });
    if (!supplier) return procurementJson({ message: "Поставщик не найден" }, 404);
    return procurementJson({ supplier });
  } catch (error) {
    return procurementErrorResponse(error, "Read procurement supplier");
  }
}

export async function PATCH(request: Request, route: { params: Promise<{ supplierId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_suppliers");
    const { supplierId: rawId } = await route.params;
    const supplierId = requiredId(rawId, "supplierId");
    const body = await readProcurementBody(request, ["name", "inn", "kpp", "address", "email", "phone"]);
    const data: {
      name?: string; inn?: string | null; kpp?: string | null; address?: string | null;
      email?: string | null; phone?: string | null;
    } = {};
    if (body.name !== undefined) data.name = requiredText(body.name, "name", 200);
    if (body.inn !== undefined) data.inn = optionalText(body.inn, "inn", 12) ?? null;
    if (body.kpp !== undefined) data.kpp = optionalText(body.kpp, "kpp", 9) ?? null;
    if (body.address !== undefined) data.address = optionalText(body.address, "address", 500) ?? null;
    if (body.email !== undefined) data.email = optionalText(body.email, "email", 254) ?? null;
    if (body.phone !== undefined) data.phone = optionalText(body.phone, "phone", 40) ?? null;
    if (data.name !== undefined && (!data.name || data.name.length > 200)) {
      return procurementJson({ message: "Некорректное название поставщика", code: "INVALID_INPUT" }, 400);
    }
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      return procurementJson({ message: "Некорректный email поставщика", code: "INVALID_INPUT" }, 400);
    }
    if (Object.keys(data).length === 0) {
      return procurementJson({ message: "Не указаны поля для изменения", code: "EMPTY_UPDATE" }, 400);
    }

    const supplier = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_suppliers", { write: true });
      const updated = await tx.supplier.updateMany({
        where: { id: supplierId, organizationId: actor.activeMembership.organizationId },
        data,
      });
      if (updated.count !== 1) return null;
      const result = await tx.supplier.findFirst({
        where: { id: supplierId, organizationId: actor.activeMembership.organizationId },
        select: {
          id: true, name: true, inn: true, kpp: true, address: true,
          email: true, phone: true, createdAt: true, updatedAt: true,
        },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_UPDATED", { supplierId });
      return result;
    });
    if (!supplier) return procurementJson({ message: "Поставщик не найден" }, 404);
    return procurementJson({ supplier });
  } catch (error) {
    return procurementErrorResponse(error, "Update procurement supplier");
  }
}
