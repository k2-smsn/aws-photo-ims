import { describe, expect, it } from "vitest";
import { fromCentavos, moneySchema, percentOf, toCentavos } from "../src/lib/money.ts";

describe("money helpers", () => {
  it("converts between DECIMAL strings and centavos without floats", () => {
    expect(toCentavos("1500.00")).toBe(150000);
    expect(toCentavos("0.1")).toBe(10);
    expect(toCentavos("0.10") + toCentavos("0.20")).toBe(toCentavos("0.30"));
    expect(fromCentavos(150050)).toBe("1500.50");
    expect(fromCentavos(5)).toBe("0.05");
    expect(fromCentavos(-250)).toBe("-2.50");
  });

  it("rounds a percentage half up to the centavo", () => {
    expect(percentOf(toCentavos("1000.00"), 30)).toBe(30000);
    expect(percentOf(toCentavos("333.33"), 30)).toBe(10000);
    expect(percentOf(toCentavos("0.05"), 50)).toBe(3);
  });

  it("normalizes valid amounts and rejects invalid ones", () => {
    expect(moneySchema.parse("1500")).toBe("1500.00");
    expect(moneySchema.parse(99.5)).toBe("99.50");
    expect(moneySchema.safeParse("-1").success).toBe(false);
    expect(moneySchema.safeParse("1.234").success).toBe(false);
    expect(moneySchema.safeParse("abc").success).toBe(false);
  });
});
