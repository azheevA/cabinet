import { describe, expect, it } from "vitest";
import orderData from "../../src/entities/order/model/demo-order.json";
import {
  assertOrderConsistency,
  summarizeOrder,
  type Order
} from "../../src/entities/order/model/types";
import { processingPresentation } from "../../src/entities/order/model/selectors";

const order = orderData as Order;

describe("demo order data", () => {
  it("contains ten requested positions, nine matched and one pending", () => {
    const summary = summarizeOrder(order);
    expect(order.items).toHaveLength(10);
    expect(summary.matchedCount).toBe(9);
    expect(summary.pendingCount).toBe(1);
  });

  it("sums only priced positions to exactly 131,786 rubles", () => {
    const summary = summarizeOrder(order);
    expect(summary.totalKopecks).toBe(13_178_600);
    expect(order.totalKopecks).toBe(13_178_600);
  });

  it("keeps the not-yet-matched row outside the total", () => {
    const pending = order.items.find((item) => item.status === "pending");
    expect(pending).toBeDefined();
    expect(pending?.unitPriceKopecks).toBeNull();
    expect(pending?.lineTotalKopecks).toBeNull();
    expect(pending?.supplierName).toBeNull();
  });

  it("validates row arithmetic and aggregate consistency", () => {
    expect(() => assertOrderConsistency(order)).not.toThrow();
  });

  it("rejects a mismatched line total", () => {
    const malformed: Order = {
      ...order,
      items: order.items.map((item) => item.id === 1 ? { ...item, lineTotalKopecks: 1 } : item)
    };
    expect(() => assertOrderConsistency(malformed)).toThrow(/line total/);
  });

  it("rejects an incorrect aggregate total after row validation", () => {
    const malformed: Order = { ...order, totalKopecks: 1 };
    expect(() => assertOrderConsistency(malformed)).toThrow(/Expected 1 kopecks/);
  });
});

describe("buyer-facing processing states", () => {
  it("describes all four processing stages in customer language", () => {
    expect(processingPresentation.RECEIVED.title).toBe("Заявка получена");
    expect(processingPresentation.MATCHING.title).toContain("Подбираем");
    expect(processingPresentation.OFFER_READY.badge).toBe("Нужно решение");
    expect(processingPresentation.APPROVED.title).toBe("Предложение согласовано");
  });

  it("keeps processing and payment concepts separate", () => {
    expect(processingPresentation.MATCHING.title).not.toContain("оплачено");
    expect(processingPresentation.APPROVED.title).not.toContain("оплачено");
  });

  it("explains that only the nine matched items can be approved", () => {
    expect(processingPresentation.OFFER_READY.description).toContain("9 подобранных позиций");
    expect(processingPresentation.APPROVED.description).toContain("Десятая позиция");
  });
});
