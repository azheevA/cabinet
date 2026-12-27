import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import demoOrderData from "../../src/entities/order/model/demo-order.json";
import type { Order } from "../../src/entities/order/model/types";

const { findUnique } = vi.hoisted(() => ({
  findUnique: vi.fn(),
}));

vi.mock("@/shared/lib/db/prisma", () => ({
  prisma: {
    order: {
      findUnique,
    },
  },
}));

import { getOrderByNumber } from "../../src/entities/order/api/get-order";

const demoOrder = demoOrderData as Order;
const previousDatabaseUrl = process.env.DATABASE_URL;
const previousDemoMode = process.env.USE_DEMO_DATA;

function makeDatabaseRecord() {
  return {
    number: demoOrder.number,
    paymentStatus: "UNPAID" as string,
    processingStatus: demoOrder.processingStatus,
    processedCount: demoOrder.processedCount,
    totalCount: demoOrder.totalCount,
    totalKopecks: demoOrder.totalKopecks,
    processingNote: demoOrder.processingNote,
    payer: { ...demoOrder.payer },
    invoice: { ...demoOrder.invoice },
    items: demoOrder.items.map((item) => ({
      id: `00000000-0000-4000-8000-${String(item.id).padStart(12, "0")}`,
      position: item.id,
      clientName: item.clientName,
      supplierName: item.supplierName,
      supplierSku: item.supplierSku,
      quantity: item.quantity,
      unit: item.unit,
      unitPriceKopecks: item.unitPriceKopecks,
      lineTotalKopecks: item.lineTotalKopecks,
      shippingEta: item.shippingEta,
      status: item.status.toUpperCase(),
    })),
  };
}

beforeEach(() => {
  findUnique.mockReset();
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/buyer_cabinet_test";
  delete process.env.USE_DEMO_DATA;
});

afterEach(() => {
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrl;

  if (previousDemoMode === undefined) delete process.env.USE_DEMO_DATA;
  else process.env.USE_DEMO_DATA = previousDemoMode;
});

describe("getOrderByNumber database mode", () => {
  it("maps the order, payer, invoice and all item fields from Prisma", async () => {
    const record = makeDatabaseRecord();
    record.paymentStatus = "PAID";
    findUnique.mockResolvedValue(record);

    const result = await getOrderByNumber(demoOrder.number);

    expect(findUnique).toHaveBeenCalledWith({
      where: { number: demoOrder.number, organization: { isDemo: true } },
      include: {
        payer: true,
        invoice: true,
        items: { orderBy: { position: "asc" } },
      },
    });
    expect(result).toEqual({
      ...demoOrder,
      paymentStatus: "paid",
      items: demoOrder.items.map((item) => ({
        ...item,
        databaseId: record.items[item.id - 1].id,
      })),
    });
    expect(result?.items[0]).toMatchObject({
      id: 1,
      databaseId: "00000000-0000-4000-8000-000000000001",
    });
  });

  it("scopes authenticated order reads to the active organization", async () => {
    findUnique.mockResolvedValue(makeDatabaseRecord());
    const organizationId = "10000000-0000-4000-8000-000000000001";

    await getOrderByNumber(demoOrder.number, { organizationId });

    expect(findUnique).toHaveBeenCalledWith({
      where: { number: demoOrder.number, organizationId },
      include: {
        payer: true,
        invoice: true,
        items: { orderBy: { position: "asc" } },
      },
    });
  });

  it("returns null when the requested order does not exist", async () => {
    findUnique.mockResolvedValue(null);

    await expect(getOrderByNumber("missing")).resolves.toBeNull();
  });

  it("rejects an order without payer details", async () => {
    findUnique.mockResolvedValue({ ...makeDatabaseRecord(), payer: null });

    await expect(getOrderByNumber(demoOrder.number)).rejects.toThrow(
      "У заявки отсутствуют реквизиты плательщика или счёт",
    );
  });

  it("rejects an order without an invoice", async () => {
    findUnique.mockResolvedValue({ ...makeDatabaseRecord(), invoice: null });

    await expect(getOrderByNumber(demoOrder.number)).rejects.toThrow(
      "У заявки отсутствуют реквизиты плательщика или счёт",
    );
  });

  it("rejects inconsistent persisted item totals", async () => {
    const record = makeDatabaseRecord();
    record.items[0] = { ...record.items[0], lineTotalKopecks: 1 };
    findUnique.mockResolvedValue(record);

    await expect(getOrderByNumber(demoOrder.number)).rejects.toThrow(
      /line total does not match quantity/,
    );
  });
});

describe("getOrderByNumber demo fallback", () => {
  it("returns the fixture when no database is configured", async () => {
    delete process.env.DATABASE_URL;

    await expect(getOrderByNumber(demoOrder.number)).resolves.toEqual(demoOrder);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("uses the fixture when demo mode is enabled, even if a database URL exists", async () => {
    process.env.USE_DEMO_DATA = "true";

    await expect(getOrderByNumber(demoOrder.number)).resolves.toEqual(demoOrder);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("returns null for an unknown order in demo mode", async () => {
    process.env.USE_DEMO_DATA = "true";

    await expect(getOrderByNumber("missing")).resolves.toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });
});
