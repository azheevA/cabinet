import { describe, expect, it } from "vitest";
import {
  addOfferAllocation,
  buildDemoSupplierOffers,
  calculateProcurementSummary,
  createSupplierPurchaseOrderDrafts,
  createTrainingAlternativesForItem,
  getRemainingQuantity,
  removeOfferAllocation,
  requestAlternative,
  ProcurementRuleError,
  type ProcurementAllocations,
  type ProcurementItem,
  type SupplierOffer
} from "../../src/entities/procurement";

const items: ProcurementItem[] = [
  {
    id: 1,
    clientName: "Труба DN110, 3 м",
    quantity: 8,
    unit: "шт.",
    status: "matched",
    supplierName: "Труба ПВХ DN110",
    supplierSku: "SRC-001",
    unitPriceKopecks: 203800,
    lineTotalKopecks: 1630400,
    shippingEta: "2–3 дня"
  },
  {
    id: 2,
    clientName: "Муфта DN110",
    quantity: 4,
    unit: "шт.",
    status: "matched",
    supplierName: "Муфта ПВХ DN110",
    supplierSku: "SRC-002",
    unitPriceKopecks: 10000,
    lineTotalKopecks: 40000,
    shippingEta: "2–3 дня"
  },
  {
    id: 10,
    clientName: "Тройник DN160/110 45°",
    quantity: 4,
    unit: "шт.",
    status: "pending",
    supplierName: null,
    supplierSku: null,
    unitPriceKopecks: null,
    lineTotalKopecks: null,
    shippingEta: null
  }
];

const offers: SupplierOffer[] = [
  {
    id: "source-1",
    orderItemId: 1,
    supplierId: "supplier-source",
    supplierName: "Поставщик исходного предложения",
    productName: "Труба ПВХ DN110",
    supplierSku: "SRC-001",
    unitPriceKopecks: 203800,
    availableQuantity: 100,
    minOrderQuantity: 1,
    shippingEta: "2–3 дня",
    validityDays: 5,
    compatibility: "confirmed",
    origin: "request_data",
    recommendation: "Исходное предложение"
  },
  {
    id: "alt-1",
    orderItemId: 1,
    supplierId: "supplier-north",
    supplierName: "Поставщик Север",
    productName: "Труба DN110 альтернативная",
    supplierSku: "ALT-001",
    unitPriceKopecks: 198000,
    availableQuantity: 12,
    minOrderQuantity: 2,
    shippingEta: "4–5 дней",
    validityDays: 4,
    compatibility: "review_required",
    origin: "training_alternative",
    recommendation: "Требует проверки"
  },
  {
    id: "source-2",
    orderItemId: 2,
    supplierId: "supplier-source",
    supplierName: "Поставщик исходного предложения",
    productName: "Муфта DN110",
    supplierSku: "SRC-002",
    unitPriceKopecks: 10000,
    availableQuantity: 100,
    minOrderQuantity: 1,
    shippingEta: "2–3 дня",
    validityDays: 5,
    compatibility: "confirmed",
    origin: "request_data",
    recommendation: "Исходное предложение"
  }
];

describe("procurement allocations", () => {
  it("allocates a requested quantity to one offer without mutating the previous state", () => {
    const initial: ProcurementAllocations = {};
    const next = addOfferAllocation(items[0], offers[0], 5, initial);

    expect(next[1]).toEqual([{ offerId: "source-1", quantity: 5 }]);
    expect(initial).toEqual({});
    expect(getRemainingQuantity(items[0], next)).toBe(3);
  });

  it("supports splitting one request item across multiple suppliers", () => {
    const first = addOfferAllocation(items[0], offers[0], 5, {});
    const split = addOfferAllocation(items[0], offers[1], 3, first);

    expect(split[1]).toEqual([
      { offerId: "source-1", quantity: 5 },
      { offerId: "alt-1", quantity: 3 }
    ]);
    expect(getRemainingQuantity(items[0], split)).toBe(0);
  });

  it("rejects a pending item until a sourcing offer exists", () => {
    expect(() => addOfferAllocation(items[2], offers[0], 1, {})).toThrow(ProcurementRuleError);
  });

  it("rejects an offer linked to another request item", () => {
    expect(() => addOfferAllocation(items[0], offers[2], 1, {})).toThrow(/другой товарной позиции/);
  });

  it("rejects non-positive, fractional and over-demand quantities", () => {
    expect(() => addOfferAllocation(items[0], offers[0], 0, {})).toThrow(/целое количество/);
    expect(() => addOfferAllocation(items[0], offers[0], 1.5, {})).toThrow(/целое количество/);
    expect(() => addOfferAllocation(items[0], offers[0], 9, {})).toThrow(/исходной заявке/);
  });

  it("enforces supplier stock and minimum order quantity", () => {
    expect(() => addOfferAllocation(items[0], offers[1], 1, {})).toThrow(/Минимальная партия/);
    expect(() => addOfferAllocation(items[0], offers[1], 13, {})).toThrow(/остаток поставщика/);
  });

  it("prevents adding the same offer twice", () => {
    const first = addOfferAllocation(items[0], offers[0], 2, {});
    expect(() => addOfferAllocation(items[0], offers[0], 2, first)).toThrow(/уже добавлено/);
  });

  it("rejects malformed supplier prices and availability constraints", () => {
    expect(() => addOfferAllocation(items[0], { ...offers[0], unitPriceKopecks: -1 }, 1, {})).toThrow(/некорректная цена/);
    expect(() => addOfferAllocation(items[0], { ...offers[0], availableQuantity: 1.5 }, 1, {})).toThrow(/некорректный доступный остаток/);
    expect(() => addOfferAllocation(items[0], { ...offers[0], minOrderQuantity: 0 }, 1, {})).toThrow(/некорректная минимальная партия/);
  });

  it("removes one allocation while retaining another supplier allocation", () => {
    const first = addOfferAllocation(items[0], offers[0], 5, {});
    const split = addOfferAllocation(items[0], offers[1], 3, first);
    const next = removeOfferAllocation(1, "source-1", split);

    expect(next[1]).toEqual([{ offerId: "alt-1", quantity: 3 }]);
    expect(getRemainingQuantity(items[0], next)).toBe(5);
  });

  it("restores the full remaining quantity when the last allocation is removed", () => {
    const first = addOfferAllocation(items[0], offers[0], 5, {});
    const next = removeOfferAllocation(1, "source-1", first);

    expect(next).toEqual({});
    expect(getRemainingQuantity(items[0], next)).toBe(8);
  });

  it("keeps alternative requests idempotent", () => {
    expect(requestAlternative(1, [1, 2])).toEqual([1, 2]);
    expect(requestAlternative(3, [1, 2])).toEqual([1, 2, 3]);
  });
});

describe("procurement totals and supplier orders", () => {
  it("calculates selected amounts from allocated quantities and offer prices", () => {
    const first = addOfferAllocation(items[0], offers[0], 5, {});
    const split = addOfferAllocation(items[0], offers[1], 3, first);
    const summary = calculateProcurementSummary(items, offers, split);

    expect(summary).toEqual({
      matchedItemCount: 2,
      selectedItemCount: 1,
      fullyAllocatedItemCount: 1,
      partiallyAllocatedItemCount: 0,
      allocatedQuantity: 8,
      totalKopecks: 1613000,
      pendingItemCount: 1,
      remainingMatchedQuantity: 4
    });
  });

  it("groups selected allocations into separate supplier purchase-order drafts", () => {
    const first = addOfferAllocation(items[0], offers[0], 5, {});
    const split = addOfferAllocation(items[0], offers[1], 3, first);
    const withSecondItem = addOfferAllocation(items[1], offers[2], 4, split);
    const drafts = createSupplierPurchaseOrderDrafts(items, offers, withSecondItem);

    expect(drafts).toHaveLength(2);
    expect(drafts.map((draft) => draft.supplierId).sort()).toEqual(["supplier-north", "supplier-source"]);
    expect(drafts.find((draft) => draft.supplierId === "supplier-source")?.totalKopecks).toBe(1059000);
    expect(drafts.find((draft) => draft.supplierId === "supplier-north")?.totalKopecks).toBe(594000);
    expect(drafts.reduce((total, draft) => total + draft.totalKopecks, 0)).toBe(1653000);
    expect(drafts.every((draft) => draft.number.startsWith("DEMO-PO-"))).toBe(true);
  });

  it("rejects unknown offers and invalid purchase order references", () => {
    const corrupted: ProcurementAllocations = { 1: [{ offerId: "missing", quantity: 1 }] };
    expect(() => calculateProcurementSummary(items, offers, corrupted)).toThrow(/неизвестное предложение/);
    expect(() => createSupplierPurchaseOrderDrafts(items, offers, corrupted)).toThrow(/определить поставщика/);
  });

  it("rejects corrupted purchase allocations below the minimum lot or above stock", () => {
    const minimumLotOffer = { ...offers[1], minOrderQuantity: 4 };
    const tooSmall: ProcurementAllocations = { 1: [{ offerId: minimumLotOffer.id, quantity: 2 }] };
    expect(() => createSupplierPurchaseOrderDrafts(items, [offers[0], minimumLotOffer, offers[2]], tooSmall)).toThrow(/минимальной партии/);

    const lowStockOffer = { ...offers[1], availableQuantity: 6 };
    const tooMuch: ProcurementAllocations = { 1: [{ offerId: lowStockOffer.id, quantity: 7 }] };
    expect(() => createSupplierPurchaseOrderDrafts(items, [offers[0], lowStockOffer, offers[2]], tooMuch)).toThrow(/остаток поставщика/);
  });


  it("rejects corrupted zero, negative and duplicate allocations when calculating totals", () => {
    expect(() => calculateProcurementSummary(items, offers, { 1: [{ offerId: "source-1", quantity: 0 }] })).toThrow(/положительное целое/);
    expect(() => calculateProcurementSummary(items, offers, { 1: [{ offerId: "source-1", quantity: -1 }] })).toThrow(/положительное целое/);
    expect(() => calculateProcurementSummary(items, offers, { 1: [{ offerId: "source-1", quantity: 2 }, { offerId: "source-1", quantity: 2 }] })).toThrow(/дважды/);
  });

  it("rejects corrupt allocations that exceed the original requested quantity", () => {
    const corrupted: ProcurementAllocations = {
      1: [
        { offerId: "source-1", quantity: 8 },
        { offerId: "alt-1", quantity: 2 }
      ]
    };

    expect(() => calculateProcurementSummary(items, offers, corrupted)).toThrow(/превышает потребность/);
    expect(() => createSupplierPurchaseOrderDrafts(items, offers, corrupted)).toThrow(/превышает потребность/);
  });

  it("builds source offers only for matched rows and includes available seeded alternatives", () => {
    const generated = buildDemoSupplierOffers(items);

    expect(generated.filter((offer) => offer.origin === "request_data")).toHaveLength(2);
    expect(generated.filter((offer) => offer.origin === "training_alternative")).toHaveLength(4);
    expect(generated.some((offer) => offer.orderItemId === 10)).toBe(false);
    expect(generated.find((offer) => offer.id === "source-1")?.availableQuantity).toBeNull();
    expect(generated.find((offer) => offer.id === "source-1")?.supplierName).toContain("Поставщик не указан");
    expect(generated.find((offer) => offer.id === "source-2")?.supplierId).not.toBe(generated.find((offer) => offer.id === "source-1")?.supplierId);
  });


  it("provides two distinct supplier quotes for matched rows without a curated comparison seed", () => {
    const unseededItem: ProcurementItem = {
      ...items[0],
      id: 99,
      clientName: "Клапан обратный DN50",
      supplierName: "Клапан обратный латунный DN50",
      supplierSku: "SRC-099"
    };
    const generated = buildDemoSupplierOffers([unseededItem]);
    const supplierOffers = generated.filter((offer) => offer.origin === "training_alternative");

    expect(generated).toHaveLength(3);
    expect(supplierOffers).toHaveLength(2);
    expect(new Set(supplierOffers.map((offer) => offer.supplierId)).size).toBe(2);
    expect(new Set(supplierOffers.map((offer) => offer.unitPriceKopecks)).size).toBe(2);
  });

  it("creates generic training alternatives for an already matched row", () => {
    const generated = createTrainingAlternativesForItem(items[1]);

    expect(generated).toHaveLength(2);
    expect(generated.map((offer) => offer.unitPriceKopecks)).toEqual([9600, 10400]);
    expect(generated.every((offer) => offer.compatibility === "review_required")).toBe(true);
  });

  it("creates two clearly marked training offers for the previously pending item", () => {
    const generated = createTrainingAlternativesForItem(items[2]);

    expect(generated).toHaveLength(2);
    expect(generated.every((offer) => offer.orderItemId === 10)).toBe(true);
    expect(generated.every((offer) => offer.origin === "training_alternative")).toBe(true);
    expect(generated.every((offer) => offer.compatibility === "review_required")).toBe(true);
    expect(generated.map((offer) => offer.availableQuantity)).toEqual([6, 10]);
  });
});
