import { prisma } from "@/shared/lib/db/prisma";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import {
  lockProcurementActor,
  optionalText,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requiredText,
  boundedLimit,
  requireProcurementActor,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const search = url.searchParams.get("q")?.trim();
    const take = boundedLimit(url.searchParams.get("limit"));
    const suppliers = await prisma.supplier.findMany({
      where: {
        organizationId: actor.activeMembership.organizationId,
        ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
      },
      select: {
        id: true, name: true, inn: true, kpp: true, address: true,
        email: true, phone: true, createdAt: true, updatedAt: true,
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take,
    });
    return procurementJson({ suppliers });
  } catch (error) {
    return procurementErrorResponse(error, "List procurement suppliers");
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "manage_suppliers");
    const body = await readProcurementBody(request, ["name", "inn", "kpp", "address", "email", "phone"]);
    const name = requiredText(body.name, "name", 200);
    const inn = optionalText(body.inn, "inn", 12);
    const kpp = optionalText(body.kpp, "kpp", 9);
    const address = optionalText(body.address, "address", 500);
    const email = optionalText(body.email, "email", 254);
    const phone = optionalText(body.phone, "phone", 40);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return procurementJson({ message: "Некорректный email поставщика", code: "INVALID_INPUT" }, 400);
    }

    const supplier = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "manage_suppliers", { write: true });
      const created = await tx.supplier.create({
        data: {
          organizationId: actor.activeMembership.organizationId,
          name, inn, kpp, address, email, phone,
        },
        select: {
          id: true, name: true, inn: true, kpp: true, address: true,
          email: true, phone: true, createdAt: true, updatedAt: true,
        },
      });
      await writeProcurementAudit(tx, actor, "SUPPLIER_CREATED", { supplierId: created.id });
      return created;
    });
    return procurementJson({ supplier }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Create procurement supplier");
  }
}
