import { assertSameOrigin } from "@/shared/lib/auth/csrf";
import { AuthError } from "@/shared/lib/auth/errors";
import { prisma } from "@/shared/lib/db/prisma";
import {
  lockProcurementActor,
  procurementErrorResponse,
  procurementJson,
  readProcurementBody,
  requireProcurementActor,
  writeProcurementAudit,
} from "@/shared/lib/procurement/api";
import {
  classifyOrderImport,
  createOrderImportIdentityKey,
  ORDER_IMPORT_SOURCE,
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
      return procurementJson({
        message: "Файл содержит ошибки. Исправьте строки и повторите предварительную проверку.",
        code: "IMPORT_VALIDATION_FAILED",
        issues: parsed.issues,
      }, 422);
    }
    if (parsed.orders.length === 0) {
      throw new AuthError("В файле нет заказов для импорта", 400, "IMPORT_EMPTY");
    }

    const organizationId = actor.activeMembership.organizationId;
    const result = await prisma.$transaction(async (tx) => {
      await lockProcurementActor(tx, actor, "import_source_orders", { write: true });

      // Serialize imports within one tenant. The unique DB indexes remain the
      // final guard if another writer creates a conflicting order concurrently.
      await tx.$queryRaw`
        SELECT 1 AS locked
        FROM pg_advisory_xact_lock(hashtextextended(${`buyer-cabinet-source-order-import:${organizationId}`}, 0))
      `;

      const existingOrders = await tx.order.findMany({
        where: {
          OR: [
            { externalIdentityKey: { in: parsed.orders.map((order) => createOrderImportIdentityKey(organizationId, order.externalId)) } },
            { number: { in: parsed.orders.map((order) => order.number) } },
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
      const conflicts = decisions.filter((decision) => decision.status === "CONFLICT");
      if (conflicts.length > 0) {
        return { createdOrders: 0, createdItems: 0, skippedDuplicates: 0, conflicts };
      }

      let createdOrders = 0;
      let createdItems = 0;
      for (const order of parsed.orders) {
        const decision = decisions.find((entry) => entry.externalOrderId === order.externalId);
        if (decision?.status === "ALREADY_IMPORTED") continue;

        await tx.order.create({
          data: {
            number: order.number,
            externalSource: ORDER_IMPORT_SOURCE,
            externalId: order.externalId,
            externalPayloadHash: order.payloadHash,
            externalIdentityKey: createOrderImportIdentityKey(organizationId, order.externalId),
            sourceOrderDate: order.sourceOrderDate,
            organizationId,
            currency: order.currency,
            paymentStatus: "UNPAID",
            processingStatus: "RECEIVED",
            processedCount: 0,
            totalCount: order.items.length,
            totalKopecks: order.totalKopecks,
            processingNote: "Исходный заказ импортирован из CSV/XLSX",
            payer: {
              create: {
                name: order.payer.name,
                inn: order.payer.inn,
                kpp: order.payer.kpp,
                address: order.payer.address,
                email: order.payer.email,
                isFictional: false,
                note: order.payer.note || "Импортировано из CSV/XLSX",
              },
            },
            items: {
              create: order.items.map((item) => ({
                position: item.position,
                clientName: item.clientName,
                supplierName: item.supplierName,
                supplierSku: item.supplierSku,
                quantity: item.quantity,
                unit: item.unit,
                unitPriceKopecks: item.unitPriceKopecks,
                lineTotalKopecks: item.lineTotalKopecks,
                shippingEta: item.shippingEta,
                status: "PENDING",
              })),
            },
          },
        });
        createdOrders += 1;
        createdItems += order.items.length;
      }

      const skippedDuplicates = decisions.filter((decision) => decision.status === "ALREADY_IMPORTED").length;
      if (createdOrders > 0) {
        await writeProcurementAudit(tx, actor, "SOURCE_ORDERS_IMPORTED", {
          source: ORDER_IMPORT_SOURCE,
          createdOrders,
          createdItems,
          skippedDuplicates,
          sourceRowCount: parsed.sourceRowCount,
        });
      }
      return { createdOrders, createdItems, skippedDuplicates, conflicts: [] };
    }, { maxWait: 5_000, timeout: 20_000 });

    if (result.conflicts.length > 0) {
      return procurementJson({
        message: "Импорт остановлен: часть заказов конфликтует с уже существующими данными. Ничего не записано.",
        code: "IMPORT_CONFLICT",
        conflicts: result.conflicts,
      }, 409);
    }
    return procurementJson({
      imported: true,
      ...result,
      message: result.createdOrders > 0
        ? `Импортировано заказов: ${result.createdOrders}; позиций: ${result.createdItems}; повторов пропущено: ${result.skippedDuplicates}.`
        : `Новых заказов нет. Уже импортировано ранее: ${result.skippedDuplicates}.`,
    }, result.createdOrders > 0 ? 201 : 200);
  } catch (error) {
    return procurementErrorResponse(error, "Import source orders");
  }
}
