import demoOrderData from "../model/demo-order.json";
import { assertOrderConsistency, type Order, type PaymentStatus } from "../model/types";

/**
 * Loads an order from PostgreSQL when DATABASE_URL is configured.
 * The static training fixture keeps the public demo available without a database.
 */
export interface GetOrderOptions {
  organizationId?: string;
}

export async function getOrderByNumber(
  number: string,
  options: GetOrderOptions = {},
): Promise<Order | null> {
  if (!process.env.DATABASE_URL || process.env.USE_DEMO_DATA === "true") {
    if (options.organizationId || number !== demoOrderData.number) return null;

    const demoOrder = demoOrderData as Order;
    assertOrderConsistency(demoOrder);
    return demoOrder;
  }

  const { prisma } = await import("@/shared/lib/db/prisma");
  const record = await prisma.order.findUnique({
    where: {
      number,
      ...(options.organizationId
        ? { organizationId: options.organizationId }
        : { organization: { isDemo: true } }),
    },
    include: {
      payer: true,
      invoice: true,
      items: { orderBy: { position: "asc" } }
    }
  });

  if (!record) return null;
  if (!record.payer || !record.invoice) {
    throw new Error("У заявки отсутствуют реквизиты плательщика или счёт");
  }

  const order: Order = {
    number: record.number,
    paymentStatus: record.paymentStatus.toLowerCase() as PaymentStatus,
    processingStatus: record.processingStatus,
    processedCount: record.processedCount,
    totalCount: record.totalCount,
    currency: "RUB",
    totalKopecks: record.totalKopecks,
    processingNote: record.processingNote,
    payer: {
      name: record.payer.name,
      inn: record.payer.inn,
      kpp: record.payer.kpp,
      address: record.payer.address,
      email: record.payer.email,
      isFictional: record.payer.isFictional,
      note: record.payer.note
    },
    invoice: {
      number: record.invoice.number,
      filename: record.invoice.filename,
      url: record.invoice.url,
      isTraining: record.invoice.isTraining,
      note: record.invoice.note
    },
    items: record.items.map((item) => ({
      databaseId: item.id,
      id: item.position,
      clientName: item.clientName,
      supplierName: item.supplierName,
      supplierSku: item.supplierSku,
      quantity: item.quantity,
      unit: item.unit,
      unitPriceKopecks: item.unitPriceKopecks,
      lineTotalKopecks: item.lineTotalKopecks,
      shippingEta: item.shippingEta,
      status: item.status.toLowerCase() as "matched" | "pending"
    }))
  };

  assertOrderConsistency(order);
  return order;
}
