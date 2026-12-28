import { AuthError } from "@/shared/lib/auth/errors";
import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import { prisma } from "@/shared/lib/db/prisma";
import {
  boundedLimit,
  lockProcurementActor,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  requiredId,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statuses = ["DRAFT", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
const openStatuses = ["DRAFT", "IN_PROGRESS"] as const;

export async function GET(request: Request) {
  try {
    const actor = await requireProcurementActor(request, "view_procurement");
    const url = new URL(request.url);
    const rawStatus = url.searchParams.get("status");
    const status = rawStatus && statuses.includes(rawStatus as (typeof statuses)[number])
      ? rawStatus as (typeof statuses)[number]
      : undefined;
    if (rawStatus && !status) {
      return procurementJson({ message: "Недопустимый статус закупочного цикла", code: "INVALID_QUERY" }, 400);
    }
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

/**
 * Starts a new immutable procurement snapshot from an existing tenant-owned
 * source order. The client supplies orderId and an optional repeat confirmation;
 * all item facts are read from PostgreSQL inside the transaction. At most one DRAFT/IN_PROGRESS cycle may
 * exist for a source order. The client may confirm a later cycle after a
 * previous one has closed; item snapshots always come from the database.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await requireProcurementActor(request, "create_procurement_requests");
    const body = await readProcurementBody(request, ["orderId", "confirmRepeat"]);
    const orderId = requiredId(body.orderId, "orderId");
    if (body.confirmRepeat !== undefined && typeof body.confirmRepeat !== "boolean") {
      throw new AuthError("Подтверждение повторного цикла должно быть логическим значением", 400, "INVALID_INPUT");
    }
    const confirmRepeat = body.confirmRepeat === true;
    const organizationId = actor.activeMembership.organizationId;

    const created = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "create_procurement_requests", { write: true });

      // Locking the source order serializes concurrent cycle-number allocation
      // and the check that no open cycle already exists.
      const lockedOrder = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
          FROM "Order"
         WHERE "id" = ${orderId}
           AND "organizationId" = ${organizationId}
         FOR UPDATE
      `;
      if (lockedOrder.length !== 1) return null;

      const sourceOrder = await tx.order.findFirst({
        where: { id: orderId, organizationId },
        select: {
          id: true,
          items: {
            orderBy: { position: "asc" },
            select: { id: true, position: true, clientName: true, quantity: true, unit: true },
          },
        },
      });
      if (!sourceOrder) return null;
      if (sourceOrder.items.length === 0) {
        throw new AuthError("В исходном заказе нет товарных позиций", 409, "ORDER_HAS_NO_ITEMS");
      }
      if (sourceOrder.items.some((item) => !Number.isSafeInteger(item.quantity) || item.quantity <= 0)) {
        throw new AuthError("В исходном заказе есть некорректное количество", 409, "ORDER_ITEMS_INVALID");
      }

      const activeCycle = await tx.procurementRequest.findFirst({
        where: { organizationId, orderId, status: { in: [...openStatuses] } },
        select: { id: true, cycleNumber: true, status: true },
      });
      if (activeCycle) {
        throw new AuthError(
          `У заказа уже есть открытый закупочный цикл №${activeCycle.cycleNumber}`,
          409,
          "ACTIVE_PROCUREMENT_CYCLE_EXISTS",
        );
      }

      const latestCycle = await tx.procurementRequest.findFirst({
        where: { organizationId, orderId },
        orderBy: { cycleNumber: "desc" },
        select: { id: true, cycleNumber: true, status: true },
      });
      if (latestCycle && !confirmRepeat) {
        throw new AuthError(
          `У заказа уже был закупочный цикл №${latestCycle.cycleNumber} со статусом ${latestCycle.status}. Подтвердите создание следующего цикла.`,
          409,
          "PROCUREMENT_CYCLE_REPEAT_CONFIRMATION_REQUIRED",
        );
      }
      const cycleNumber = (latestCycle?.cycleNumber ?? 0) + 1;
      const procurementRequest = await tx.procurementRequest.create({
        data: { organizationId, orderId, cycleNumber, status: "DRAFT" },
        select: { id: true, orderId: true, cycleNumber: true, status: true, createdAt: true },
      });

      await tx.procurementRequestItem.createMany({
        data: sourceOrder.items.map((item) => ({
          organizationId,
          procurementRequestId: procurementRequest.id,
          requestOrderId: sourceOrder.id,
          sourceOrderId: sourceOrder.id,
          sourceOrderItemId: item.id,
          position: item.position,
          clientName: item.clientName,
          requestedQuantity: item.quantity,
          unit: item.unit,
        })),
      });

      await writeProcurementAudit(tx, actor, "PROCUREMENT_REQUEST_CREATED", {
        procurementRequestId: procurementRequest.id,
        orderId,
        cycleNumber,
        itemCount: sourceOrder.items.length,
      });

      return { ...procurementRequest, itemCount: sourceOrder.items.length };
    }, { maxWait: 5_000, timeout: 15_000 });

    if (!created) return procurementJson({ message: "Исходный заказ не найден в активной организации", code: "ORDER_NOT_FOUND" }, 404);
    return procurementJson({ procurementRequest: created }, 201);
  } catch (error) {
    return procurementErrorResponse(error, "Create procurement request cycle");
  }
}
