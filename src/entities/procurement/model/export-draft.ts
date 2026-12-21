import type { SupplierPurchaseOrderDraft } from "./types";

function startsWithFormulaCharacter(value: string): boolean {
  let index = 0;

  while (index < value.length) {
    const character = value[index];
    const code = value.charCodeAt(index);

    if (code <= 0x1f || /\s/.test(character)) {
      index += 1;
      continue;
    }

    return character === "=" || character === "+" || character === "@" || character === "-";
  }

  return false;
}

function csvCell(value: string | number | null): string {
  const raw = String(value ?? "");
  const safe = startsWithFormulaCharacter(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function rublesFromKopecks(kopecks: number): string {
  return (kopecks / 100).toFixed(2).replace(".", ",");
}

function safeFilenamePart(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 60) || "supplier";
}

export function buildSupplierPurchaseOrderCsv(draft: SupplierPurchaseOrderDraft): string {
  if (draft.lines.length === 0) {
    throw new Error("Нельзя экспортировать пустой черновик заказа.");
  }

  const rows: (string | number | null)[][] = [
    ["Документ", "Черновик заказа поставщику"],
    ["Номер черновика", draft.number],
    ["Поставщик", draft.supplierName],
    ["Код поставщика", draft.supplierId],
    ["Количество строк", draft.lines.length],
    ["Итого, RUB", rublesFromKopecks(draft.totalKopecks)],
    [],
    [
      "№ позиции заявки",
      "Исходная позиция покупателя",
      "Товар поставщика",
      "Артикул",
      "Количество",
      "Единица",
      "Цена за единицу, RUB",
      "Сумма, RUB",
      "Срок отгрузки"
    ],
    ...draft.lines.map((line) => [
      line.position,
      line.clientName,
      line.supplierProductName,
      line.supplierSku,
      line.quantity,
      line.unit,
      rublesFromKopecks(line.unitPriceKopecks),
      rublesFromKopecks(line.lineTotalKopecks),
      line.shippingEta
    ]),
    [],
    ["ИТОГО", "", "", "", "", "", "", rublesFromKopecks(draft.totalKopecks), ""]
  ];

  return `\uFEFF${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
}

export function buildSupplierPurchaseOrderFilename(draft: SupplierPurchaseOrderDraft): string {
  return `${safeFilenamePart(draft.number)}-${safeFilenamePart(draft.supplierName)}.csv`;
}
