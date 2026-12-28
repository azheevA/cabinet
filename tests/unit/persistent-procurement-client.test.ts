import { describe, expect, it } from "vitest";
import {
  formatKopecks,
  parseOptionalInteger,
  parseRublesToKopecks,
} from "../../src/features/persistent-procurement/api/client";

describe("persistent procurement form parsing", () => {
  it("converts decimal rubles to integer kopecks without floating point arithmetic", () => {
    expect(parseRublesToKopecks("1250,05")).toBe(125005);
    expect(parseRublesToKopecks("1250.5")).toBe(125050);
    expect(parseRublesToKopecks("0")).toBe(0);
    expect(parseRublesToKopecks("21474836.47")).toBe(2_147_483_647);
  });

  it("rejects malformed or out-of-range prices", () => {
    expect(parseRublesToKopecks("12,345")).toBeNull();
    expect(parseRublesToKopecks("-1")).toBeNull();
    expect(parseRublesToKopecks("1e4")).toBeNull();
    expect(parseRublesToKopecks("999999999")).toBeNull();
    expect(parseRublesToKopecks("21474836.48")).toBeNull();
  });

  it("distinguishes empty optional integers from malformed values", () => {
    const form = new FormData();
    form.set("empty", "");
    form.set("valid", "25");
    form.set("invalid", "2.5");

    expect(parseOptionalInteger(form.get("empty"))).toBeNull();
    expect(parseOptionalInteger(form.get("valid"))).toBe(25);
    expect(parseOptionalInteger(form.get("invalid"))).toBeUndefined();
    expect(parseOptionalInteger(form.get("missing"))).toBeUndefined();
  });
});

describe("persistent procurement currency formatting", () => {
  it("formats string and number kopeck amounts without floating-point rounding", () => {
    expect(formatKopecks("13178600")).toMatch(/^131\s786,00 ₽$/);
    expect(formatKopecks(125005)).toMatch(/^1\s250,05 ₽$/);
  });
});
