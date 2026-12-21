export type PaymentStatus = "unpaid" | "paid";
export type ItemStatus = "matched" | "pending";
export type ProcessingStatus = "RECEIVED" | "MATCHING" | "OFFER_READY" | "APPROVED";

export interface OrderItem {
  /** Stable PostgreSQL identity; null for static demo fixtures without persisted rows. */
  databaseId: string | null;
  /** Human-facing position within the order. */
  id: number;
  clientName: string;
  supplierName: string | null;
  supplierSku: string | null;
  quantity: number;
  unit: string;
  unitPriceKopecks: number | null;
  lineTotalKopecks: number | null;
  shippingEta: string | null;
  status: ItemStatus;
}

export interface OrderPayer {
  name: string;
  inn: string;
  kpp: string;
  address: string;
  email: string;
  isFictional: boolean;
  note: string;
}

export interface OrderInvoice {
  number: string;
  filename: string;
  url: string;
  isTraining: boolean;
  note: string;
}

export interface Order {
  number: string;
  paymentStatus: PaymentStatus;
  processingStatus: ProcessingStatus;
  processedCount: number;
  totalCount: number;
  currency: "RUB";
  totalKopecks: number;
  payer: OrderPayer;
  invoice: OrderInvoice;
  items: OrderItem[];
  processingNote: string;
}

export interface OrderSummary {
  matchedCount: number;
  pendingCount: number;
  totalKopecks: number;
}

export function summarizeOrder(order: Pick<Order, "items">): OrderSummary {
  return order.items.reduce<OrderSummary>(
    (summary, item) => {
      if (item.status === "matched" && item.lineTotalKopecks !== null) {
        summary.matchedCount += 1;
        summary.totalKopecks += item.lineTotalKopecks;
      } else {
        summary.pendingCount += 1;
      }
      return summary;
    },
    { matchedCount: 0, pendingCount: 0, totalKopecks: 0 }
  );
}

export function assertOrderConsistency(order: Order): void {
  if (order.items.length !== order.totalCount) {
    throw new Error(`Expected ${order.totalCount} order rows, received ${order.items.length}`);
  }

  // Validate each row before checking aggregates so the error points to the
  // malformed item instead of reporting only a secondary order-total mismatch.
  for (const item of order.items) {
    if (item.status === "pending" && (item.lineTotalKopecks !== null || item.unitPriceKopecks !== null)) {
      throw new Error(`Pending item ${item.id} must not contain a price or line total`);
    }
    if (item.status === "matched" && (item.lineTotalKopecks === null || item.unitPriceKopecks === null)) {
      throw new Error(`Matched item ${item.id} must contain a price and line total`);
    }
    if (item.status === "matched" && item.lineTotalKopecks !== item.quantity * item.unitPriceKopecks!) {
      throw new Error(`Item ${item.id} line total does not match quantity × unit price`);
    }
  }

  const summary = summarizeOrder(order);

  if (summary.matchedCount !== order.processedCount) {
    throw new Error(`Expected ${order.processedCount} matched rows, received ${summary.matchedCount}`);
  }
  if (summary.totalKopecks !== order.totalKopecks) {
    throw new Error(`Expected ${order.totalKopecks} kopecks, received ${summary.totalKopecks}`);
  }
}
