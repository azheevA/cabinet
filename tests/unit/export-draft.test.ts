import { describe, expect, it } from "vitest";
import { buildSupplierPurchaseOrderCsv, buildSupplierPurchaseOrderFilename } from "@/entities/procurement";
import type { SupplierPurchaseOrderDraft } from "@/entities/procurement";

const draft: SupplierPurchaseOrderDraft = {
  id: "supplier-a",
  number: "DEMO-PO-007",
  supplierId: "supplier-a",
  supplierName: "ООО «СнабКомплект»",
  quantityByUnit: { "шт.": 3 },
  totalKopecks: 594000,
  lines: [
    {
      orderItemId: 1,
      position: 1,
      clientName: "Труба НПВХ DN110, 3 м",
      supplierProductName: "Труба ПВХ SN4 DN110, 3000 мм",
      supplierSku: "TRAIN-ALT-001-A",
      quantity: 3,
      unit: "шт.",
      unitPriceKopecks: 198000,
      lineTotalKopecks: 594000,
      shippingEta: "4–5 рабочих дней"
    }
  ]
};

describe("supplier purchase order export", () => {
  it("exports only the lines and totals belonging to the selected draft", () => {
    const csv = buildSupplierPurchaseOrderCsv(draft);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("DEMO-PO-007");
    expect(csv).toContain("ООО «СнабКомплект»");
    expect(csv).toContain("Труба ПВХ SN4 DN110, 3000 мм");
    expect(csv).toContain("5940,00");
    expect(csv).toContain("TRAIN-ALT-001-A");
    expect(csv).not.toContain("Другой поставщик");
    expect(csv).not.toContain("invoice-demo");
  });

  it("escapes delimiters, quotes and formula-like text", () => {
    const unsafeDraft = {
      ...draft,
      supplierName: "=HYPERLINK(\"https://example.invalid\")",
      lines: [{
        ...draft.lines[0],
        clientName: "@SUM(A1:A2);\"тест\""
      }]
    };
    const csv = buildSupplierPurchaseOrderCsv(unsafeDraft);

    expect(csv).toContain("'=HYPERLINK(");
    expect(csv).toContain("'@SUM(A1:A2);\"\"тест\"\"");
  });

  it("protects formulas preceded by whitespace or control characters", () => {
    const unsafeDraft = {
      ...draft,
      lines: [{
        ...draft.lines[0],
        clientName: "\t=2+2"
      }]
    };

    expect(buildSupplierPurchaseOrderCsv(unsafeDraft)).toContain("'\t=2+2");
  });

  it("creates a filesystem-safe name based on the draft number and supplier", () => {
    expect(buildSupplierPurchaseOrderFilename(draft)).toBe("DEMO-PO-007-ООО-«СнабКомплект».csv");
  });

  it("does not export an empty draft", () => {
    expect(() => buildSupplierPurchaseOrderCsv({ ...draft, lines: [] })).toThrow("Нельзя экспортировать пустой черновик заказа.");
  });
});
