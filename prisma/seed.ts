import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import orderData from "../src/entities/order/model/demo-order.json";

const prisma = new PrismaClient();

async function main() {
  const order = orderData;

  await prisma.order.deleteMany({ where: { number: order.number } });
  await prisma.order.create({
    data: {
      number: order.number,
      paymentStatus: order.paymentStatus.toUpperCase() as "UNPAID" | "PAID",
      processingStatus: order.processingStatus as "MATCHING",
      currency: order.currency,
      processedCount: order.processedCount,
      totalCount: order.totalCount,
      totalKopecks: order.totalKopecks,
      processingNote: order.processingNote,
      payer: { create: order.payer },
      invoice: { create: order.invoice },
      items: {
        create: order.items.map((item) => ({
          position: item.id,
          clientName: item.clientName,
          supplierName: item.supplierName,
          supplierSku: item.supplierSku,
          quantity: item.quantity,
          unit: item.unit,
          unitPriceKopecks: item.unitPriceKopecks,
          lineTotalKopecks: item.lineTotalKopecks,
          shippingEta: item.shippingEta,
          status: item.status.toUpperCase() as "MATCHED" | "PENDING"
        }))
      }
    }
  });

  console.info(`Seeded demo order ${order.number} (${order.items.length} rows).`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
