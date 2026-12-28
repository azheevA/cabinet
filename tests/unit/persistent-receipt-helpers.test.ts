import { describe, expect, it } from "vitest";
import {
  calculatePostedReceiptQuantities,
  getReceiptPostingIssues,
} from "../../src/features/persistent-procurement/api/receipt-helpers";

describe("persistent receipt fulfillment summaries", () => {
  it("sums only posted receipt quantities by purchase-order item", () => {
    const totals = calculatePostedReceiptQuantities([
      { status: "DRAFT", items: [{ supplierPurchaseOrderItemId: "line-a", receivedQuantity: 3 }] },
      { status: "POSTED", items: [
        { supplierPurchaseOrderItemId: "line-a", receivedQuantity: 4 },
        { supplierPurchaseOrderItemId: "line-b", receivedQuantity: 2 },
      ] },
      { status: "VOIDED", items: [{ supplierPurchaseOrderItemId: "line-a", receivedQuantity: 5 }] },
      { status: "POSTED", items: [{ supplierPurchaseOrderItemId: "line-a", receivedQuantity: 1 }] },
    ]);

    expect(totals.get("line-a")).toBe(5);
    expect(totals.get("line-b")).toBe(2);
    expect(totals.has("line-c")).toBe(false);
  });
});

describe("receipt posting reconciliation", () => {
  it("requires one exact shortage discrepancy for an incomplete receipt line", () => {
    expect(getReceiptPostingIssues([{
      expectedQuantity: 10,
      receivedQuantity: 7,
      acceptedQuantity: 7,
      rejectedQuantity: 0,
      discrepancies: [{ kind: "SHORTAGE", quantity: 3 }],
    }])).toEqual([]);

    expect(getReceiptPostingIssues([{
      expectedQuantity: 10,
      receivedQuantity: 7,
      acceptedQuantity: 7,
      rejectedQuantity: 0,
      discrepancies: [],
    }])).toContain("Для строки заказа нужна недостача 3 шт. в точном количестве.");
  });

  it("rejects shortage discrepancies on a fully received line", () => {
    expect(getReceiptPostingIssues([{
      expectedQuantity: 10,
      receivedQuantity: 10,
      acceptedQuantity: 10,
      rejectedQuantity: 0,
      discrepancies: [{ kind: "SHORTAGE", quantity: 1 }],
    }])).toContain("Для полностью полученной строки не должно быть расхождения «Недостача».");
  });

  it("checks damage against rejected quantity and other discrepancy kinds against received quantity", () => {
    const issues = getReceiptPostingIssues([{
      expectedQuantity: 5,
      receivedQuantity: 5,
      acceptedQuantity: 2,
      rejectedQuantity: 3,
      discrepancies: [
        { kind: "DAMAGE", quantity: 4 },
        { kind: "QUALITY", quantity: 6 },
      ],
    }]);
    expect(issues).toHaveLength(2);
  });

  it("checks received quantity cannot exceed the receipt's expected snapshot", () => {
    expect(getReceiptPostingIssues([{
      expectedQuantity: 4,
      receivedQuantity: 5,
      acceptedQuantity: 5,
      rejectedQuantity: 0,
      discrepancies: [],
    }])).toContain("Полученное количество превышает ожидаемое по строке поступления.");
  });
});
