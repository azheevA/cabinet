import "dotenv/config";
import orderData from "../src/entities/order/model/demo-order.json";
import { assertSafeSeedTarget } from "./seed-safety";

// This stable ID is also inserted by the organization backfill migration.
const DEMO_ORGANIZATION_ID = "10000000-0000-4000-8000-000000000001";

async function main() {
  const target = assertSafeSeedTarget(process.env.DATABASE_URL);
  const { prisma } = await import("../src/shared/lib/db/prisma");
  const order = orderData;

  const orderFields = {
    paymentStatus: order.paymentStatus.toUpperCase() as "UNPAID" | "PAID",
    processingStatus: order.processingStatus as "MATCHING",
    currency: order.currency,
    processedCount: order.processedCount,
    totalCount: order.totalCount,
    totalKopecks: order.totalKopecks,
    processingNote: order.processingNote,
  };

  const payer = { ...order.payer };
  const invoice = { ...order.invoice };
  const items = order.items.map((item) => ({
    position: item.id,
    clientName: item.clientName,
    supplierName: item.supplierName,
    supplierSku: item.supplierSku,
    quantity: item.quantity,
    unit: item.unit,
    unitPriceKopecks: item.unitPriceKopecks,
    lineTotalKopecks: item.lineTotalKopecks,
    shippingEta: item.shippingEta,
    status: item.status.toUpperCase() as "MATCHED" | "PENDING",
  }));

  try {
    await prisma.$transaction(async (tx) => {
      const demoOrganization = await tx.organization.upsert({
        where: { id: DEMO_ORGANIZATION_ID },
        create: {
          id: DEMO_ORGANIZATION_ID,
          name: "Демонстрационная организация",
          isDemo: true,
        },
        // Preserve a name edited by an operator after initial creation.
        update: {},
        select: { id: true },
      });

      const seededOrder = await tx.order.upsert({
        where: { number: order.number },
        create: {
          number: order.number,
          ...orderFields,
          organizationId: demoOrganization.id,
          payer: { create: payer },
          invoice: { create: invoice },
        },
        update: {
          ...orderFields,
          organizationId: demoOrganization.id,
          payer: {
            upsert: {
              create: payer,
              update: payer,
            },
          },
          invoice: {
            upsert: {
              create: invoice,
              update: invoice,
            },
          },
        },
        select: { id: true },
      });

      for (const item of items) {
        await tx.orderItem.upsert({
          where: {
            orderId_position: {
              orderId: seededOrder.id,
              position: item.position,
            },
          },
          create: {
            ...item,
            orderId: seededOrder.id,
          },
          update: item,
        });
      }

      await tx.orderItem.deleteMany({
        where: {
          orderId: seededOrder.id,
          position: { notIn: items.map((item) => item.position) },
        },
      });
    }, { maxWait: 5_000, timeout: 15_000 });

    console.info(
      `Seeded demo order ${order.number} (${order.items.length} rows) in ${target.label}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  const errorMessage =
    error instanceof Error
      ? error.message.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[redacted PostgreSQL URL]")
      : "Unknown error";

  console.error(`Demo seed failed (${errorName}): ${errorMessage}`);
  process.exitCode = 1;
});
