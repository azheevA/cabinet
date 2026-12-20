import { describe, expect, it } from "vitest";
import { formatMoney, formatQuantity, formatUnitPrice } from "../../src/shared/lib/format";

describe("money and quantity formatting", () => {
  it("formats kopecks as Russian rubles", () => {
    expect(formatMoney(13_178_600).replace(/\u00a0/g, " ")).toContain("131 786");
  });

  it("formats unit prices without floating point artifacts", () => {
    expect(formatUnitPrice(203_800).replace(/\u00a0/g, " ")).toContain("2 038 ₽");
  });

  it("keeps quantity and unit together", () => {
    expect(formatQuantity(32, "шт.")).toBe("32 шт.");
  });
});
