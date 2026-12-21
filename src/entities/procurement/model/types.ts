export type OfferCompatibility = "confirmed" | "review_required";
export type OfferOrigin = "request_data" | "training_alternative";

export interface ProcurementItem {
  id: number;
  clientName: string;
  quantity: number;
  unit: string;
  status: "matched" | "pending";
  supplierName: string | null;
  supplierSku: string | null;
  unitPriceKopecks: number | null;
  lineTotalKopecks: number | null;
  shippingEta: string | null;
}

export interface SupplierOffer {
  id: string;
  orderItemId: number;
  supplierId: string;
  supplierName: string;
  productName: string;
  supplierSku: string | null;
  unitPriceKopecks: number;
  availableQuantity: number | null;
  minOrderQuantity: number | null;
  shippingEta: string;
  validityDays: number | null;
  compatibility: OfferCompatibility;
  origin: OfferOrigin;
  recommendation: string;
}

export interface OfferAllocation {
  offerId: string;
  quantity: number;
}

export type ProcurementAllocations = Record<number, OfferAllocation[]>;

export interface ProcurementSummary {
  matchedItemCount: number;
  selectedItemCount: number;
  fullyAllocatedItemCount: number;
  partiallyAllocatedItemCount: number;
  allocatedQuantity: number;
  totalKopecks: number;
  pendingItemCount: number;
  remainingMatchedQuantity: number;
}

export interface PurchaseOrderDraftLine {
  orderItemId: number;
  position: number;
  clientName: string;
  supplierProductName: string;
  supplierSku: string | null;
  quantity: number;
  unit: string;
  unitPriceKopecks: number;
  lineTotalKopecks: number;
  shippingEta: string;
}

export interface SupplierPurchaseOrderDraft {
  id: string;
  number: string;
  supplierId: string;
  supplierName: string;
  lines: PurchaseOrderDraftLine[];
  quantityByUnit: Record<string, number>;
  totalKopecks: number;
}

export class ProcurementRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProcurementRuleError";
  }
}

function assertValidOfferTerms(offer: SupplierOffer): void {
  if (!Number.isSafeInteger(offer.unitPriceKopecks) || offer.unitPriceKopecks < 0) {
    throw new ProcurementRuleError("У предложения указана некорректная цена.");
  }
  if (offer.availableQuantity !== null && (!Number.isSafeInteger(offer.availableQuantity) || offer.availableQuantity < 0)) {
    throw new ProcurementRuleError("У предложения указан некорректный доступный остаток.");
  }
  if (offer.minOrderQuantity !== null && (!Number.isSafeInteger(offer.minOrderQuantity) || offer.minOrderQuantity <= 0)) {
    throw new ProcurementRuleError("У предложения указана некорректная минимальная партия.");
  }
  if (!offer.supplierId.trim() || !offer.supplierName.trim()) {
    throw new ProcurementRuleError("У предложения не указан поставщик.");
  }
}

function assertValidAllocationQuantity(quantity: number): void {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new ProcurementRuleError("Укажите положительное целое количество.");
  }
}

export function getAllocatedQuantity(
  itemId: number,
  allocations: ProcurementAllocations
): number {
  return (allocations[itemId] ?? []).reduce((total, allocation) => total + allocation.quantity, 0);
}

export function getRemainingQuantity(
  item: ProcurementItem,
  allocations: ProcurementAllocations
): number {
  return Math.max(0, item.quantity - getAllocatedQuantity(item.id, allocations));
}

export function addOfferAllocation(
  item: ProcurementItem,
  offer: SupplierOffer,
  quantity: number,
  allocations: ProcurementAllocations
): ProcurementAllocations {
  if (item.status !== "matched") {
    throw new ProcurementRuleError("Нельзя распределить позицию, для которой ещё нет предложения.");
  }
  if (offer.orderItemId !== item.id) {
    throw new ProcurementRuleError("Предложение относится к другой товарной позиции.");
  }
  assertValidOfferTerms(offer);
  assertValidAllocationQuantity(quantity);
  if (offer.minOrderQuantity !== null && quantity < offer.minOrderQuantity) {
    throw new ProcurementRuleError(`Минимальная партия этого поставщика — ${offer.minOrderQuantity}.`);
  }
  if (offer.availableQuantity !== null && quantity > offer.availableQuantity) {
    throw new ProcurementRuleError("Количество превышает доступный остаток поставщика.");
  }
  if ((allocations[item.id] ?? []).some((allocation) => allocation.offerId === offer.id)) {
    throw new ProcurementRuleError("Это предложение уже добавлено в состав закупки.");
  }
  if (quantity > getRemainingQuantity(item, allocations)) {
    throw new ProcurementRuleError("Нельзя распределить больше, чем требуется по исходной заявке.");
  }

  return {
    ...allocations,
    [item.id]: [...(allocations[item.id] ?? []), { offerId: offer.id, quantity }]
  };
}

export function removeOfferAllocation(
  itemId: number,
  offerId: string,
  allocations: ProcurementAllocations
): ProcurementAllocations {
  const next = (allocations[itemId] ?? []).filter((allocation) => allocation.offerId !== offerId);
  const result = { ...allocations };
  if (next.length === 0) {
    delete result[itemId];
  } else {
    result[itemId] = next;
  }
  return result;
}

export function requestAlternative(
  itemId: number,
  requestedItemIds: number[]
): number[] {
  return requestedItemIds.includes(itemId) ? requestedItemIds : [...requestedItemIds, itemId];
}

function summarizeAllocations(
  items: ProcurementItem[],
  allocations: ProcurementAllocations
): Omit<ProcurementSummary, "totalKopecks"> {
  let selectedItemCount = 0;
  let fullyAllocatedItemCount = 0;
  let partiallyAllocatedItemCount = 0;
  let allocatedQuantity = 0;
  let pendingItemCount = 0;
  let remainingMatchedQuantity = 0;
  let matchedItemCount = 0;

  for (const item of items) {
    if (item.status === "pending") {
      pendingItemCount += 1;
      continue;
    }

    matchedItemCount += 1;
    const itemAllocations = allocations[item.id] ?? [];
    const allocatedForItem = itemAllocations.reduce((total, allocation) => total + allocation.quantity, 0);

    if (allocatedForItem > 0) {
      selectedItemCount += 1;
      if (allocatedForItem === item.quantity) fullyAllocatedItemCount += 1;
      else partiallyAllocatedItemCount += 1;
    }

    allocatedQuantity += allocatedForItem;
    remainingMatchedQuantity += item.quantity - allocatedForItem;
  }

  return {
    matchedItemCount,
    selectedItemCount,
    fullyAllocatedItemCount,
    partiallyAllocatedItemCount,
    allocatedQuantity,
    pendingItemCount,
    remainingMatchedQuantity
  };
}

export function calculateProcurementSummary(
  items: ProcurementItem[],
  offers: SupplierOffer[],
  allocations: ProcurementAllocations
): ProcurementSummary {
  const offerById = new Map(offers.map((offer) => [offer.id, offer]));
  const summary = summarizeAllocations(items, allocations);
  let totalKopecks = 0;

  for (const [itemId, itemAllocations] of Object.entries(allocations)) {
    const item = items.find((candidate) => candidate.id === Number(itemId));
    if (!item || item.status !== "matched") {
      throw new ProcurementRuleError("В составе закупки обнаружена позиция без актуального предложения.");
    }
    const allocatedForItem = itemAllocations.reduce((total, allocation) => total + allocation.quantity, 0);
    if (!Number.isSafeInteger(allocatedForItem) || allocatedForItem > item.quantity) {
      throw new ProcurementRuleError("Распределённое количество превышает потребность по заявке.");
    }
    const seenOfferIds = new Set<string>();
    for (const allocation of itemAllocations) {
      const offer = offerById.get(allocation.offerId);
      if (!offer || offer.orderItemId !== Number(itemId)) {
        throw new ProcurementRuleError("В составе закупки обнаружено неизвестное предложение.");
      }
      assertValidOfferTerms(offer);
      assertValidAllocationQuantity(allocation.quantity);
      if (seenOfferIds.has(offer.id)) {
        throw new ProcurementRuleError("Одно предложение не может быть распределено дважды для одной позиции.");
      }
      seenOfferIds.add(offer.id);
      if ((offer.minOrderQuantity !== null && allocation.quantity < offer.minOrderQuantity) || (offer.availableQuantity !== null && allocation.quantity > offer.availableQuantity)) {
        throw new ProcurementRuleError("Нарушены ограничения количества или минимальной партии предложения.");
      }
      totalKopecks += offer.unitPriceKopecks * allocation.quantity;
      if (!Number.isSafeInteger(totalKopecks)) {
        throw new ProcurementRuleError("Сумма закупки превышает допустимый диапазон.");
      }
    }
  }

  return { ...summary, totalKopecks };
}

export function createSupplierPurchaseOrderDrafts(
  items: ProcurementItem[],
  offers: SupplierOffer[],
  allocations: ProcurementAllocations
): SupplierPurchaseOrderDraft[] {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const offerById = new Map(offers.map((offer) => [offer.id, offer]));
  const groups = new Map<string, SupplierPurchaseOrderDraft>();

  for (const [rawItemId, itemAllocations] of Object.entries(allocations)) {
    const itemId = Number(rawItemId);
    const item = itemById.get(itemId);
    if (!item) throw new ProcurementRuleError("В закупке обнаружена неизвестная позиция.");
    if (item.status !== "matched") throw new ProcurementRuleError("Нельзя сформировать заказ по позиции без предложения.");
    const allocatedForItem = itemAllocations.reduce((total, allocation) => total + allocation.quantity, 0);
    if (!Number.isSafeInteger(allocatedForItem) || allocatedForItem > item.quantity) throw new ProcurementRuleError("Распределённое количество превышает потребность по заявке.");
    const seenOfferIds = new Set<string>();

    for (const allocation of itemAllocations) {
      const offer = offerById.get(allocation.offerId);
      if (!offer || offer.orderItemId !== itemId) {
        throw new ProcurementRuleError("Не удалось определить поставщика для выбранной позиции.");
      }
      assertValidOfferTerms(offer);
      assertValidAllocationQuantity(allocation.quantity);
      if ((offer.minOrderQuantity !== null && allocation.quantity < offer.minOrderQuantity)) {
        throw new ProcurementRuleError("В заказе обнаружено некорректное количество или не соблюдено требование минимальной партии.");
      }
      if ((offer.availableQuantity !== null && allocation.quantity > offer.availableQuantity) || seenOfferIds.has(offer.id)) {
        throw new ProcurementRuleError("Нарушен остаток поставщика или предложение задублировано.");
      }
      seenOfferIds.add(offer.id);

      let group = groups.get(offer.supplierId);
      if (!group) {
        group = {
          id: offer.supplierId,
          number: "",
          supplierId: offer.supplierId,
          supplierName: offer.supplierName,
          lines: [],
          quantityByUnit: {},
          totalKopecks: 0
        };
        groups.set(offer.supplierId, group);
      }

      const lineTotalKopecks = offer.unitPriceKopecks * allocation.quantity;
      if (!Number.isSafeInteger(lineTotalKopecks)) {
        throw new ProcurementRuleError("Сумма позиции превышает допустимый диапазон.");
      }
      group.lines.push({
        orderItemId: item.id,
        position: item.id,
        clientName: item.clientName,
        supplierProductName: offer.productName,
        supplierSku: offer.supplierSku,
        quantity: allocation.quantity,
        unit: item.unit,
        unitPriceKopecks: offer.unitPriceKopecks,
        lineTotalKopecks,
        shippingEta: offer.shippingEta
      });
      group.quantityByUnit[item.unit] = (group.quantityByUnit[item.unit] ?? 0) + allocation.quantity;
      group.totalKopecks += lineTotalKopecks;
      if (!Number.isSafeInteger(group.quantityByUnit[item.unit]) || !Number.isSafeInteger(group.totalKopecks)) {
        throw new ProcurementRuleError("Итог заказа поставщику превышает допустимый диапазон.");
      }
    }
  }

  return [...groups.values()]
    .sort((left, right) => left.supplierName.localeCompare(right.supplierName, "ru"))
    .map((group, index) => ({
      ...group,
      number: `DEMO-PO-${String(index + 1).padStart(3, "0")}`,
      lines: group.lines.sort((left, right) => left.position - right.position)
    }));
}
