export interface ReceiptPostingDiscrepancy {
  kind: "SHORTAGE" | "DAMAGE" | "QUALITY" | "WRONG_ITEM" | "OTHER";
  quantity: number;
}

export interface ReceiptPostingLine {
  expectedQuantity: number;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  discrepancies: readonly ReceiptPostingDiscrepancy[];
}

export interface PostedReceiptQuantitySource {
  status: string;
  items: readonly {
    supplierPurchaseOrderItemId: string;
    receivedQuantity: number;
  }[];
}

export function calculatePostedReceiptQuantities(
  receipts: readonly PostedReceiptQuantitySource[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const receipt of receipts) {
    if (receipt.status !== "POSTED") continue;
    for (const item of receipt.items) {
      totals.set(
        item.supplierPurchaseOrderItemId,
        (totals.get(item.supplierPurchaseOrderItemId) ?? 0) + item.receivedQuantity,
      );
    }
  }
  return totals;
}

export function getReceiptPostingIssues(items: readonly ReceiptPostingLine[]): string[] {
  const issues: string[] = [];
  if (items.length === 0) issues.push("Добавьте хотя бы одну строку поступления.");

  for (const item of items) {
    if (item.acceptedQuantity + item.rejectedQuantity !== item.receivedQuantity) {
      issues.push("Принятое и отклонённое количество должно равняться полученному.");
    }
    if (item.receivedQuantity > item.expectedQuantity) {
      issues.push("Полученное количество превышает ожидаемое по строке поступления.");
    }
    const shortage = item.expectedQuantity - item.receivedQuantity;
    const shortageDiscrepancies = item.discrepancies.filter((entry) => entry.kind === "SHORTAGE");
    if (shortage > 0 && (
      shortageDiscrepancies.length !== 1 || shortageDiscrepancies[0]?.quantity !== shortage
    )) {
      issues.push(`Для строки заказа нужна недостача ${shortage} шт. в точном количестве.`);
    }
    if (shortage === 0 && shortageDiscrepancies.length > 0) {
      issues.push("Для полностью полученной строки не должно быть расхождения «Недостача».");
    }
    for (const discrepancy of item.discrepancies) {
      if (discrepancy.kind === "DAMAGE" && discrepancy.quantity > item.rejectedQuantity) {
        issues.push("Количество повреждённого товара не может превышать отклонённое количество.");
      }
      if (["QUALITY", "WRONG_ITEM", "OTHER"].includes(discrepancy.kind) && discrepancy.quantity > item.receivedQuantity) {
        issues.push("Количество расхождения не может превышать полученное количество.");
      }
    }
  }
  return issues;
}
