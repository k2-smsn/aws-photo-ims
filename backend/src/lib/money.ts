import { z } from "zod";

// MONEY
// Amounts are DECIMAL(10,2) in MySQL and travel as strings such as "1500.00". Arithmetic happens on whole
// centavos, never on floats, so PHP 0.10 plus PHP 0.20 is exactly PHP 0.30. PayMongo also counts in centavos.

const MONEY_PATTERN = /^\d{1,8}(\.\d{1,2})?$/;

export function toCentavos(amount: string): number {
  const [whole = "0", fraction = ""] = amount.trim().split(".");
  const negative = whole.startsWith("-");
  const centavos = Math.abs(Number(whole)) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
  return negative ? -centavos : centavos;
}

export function fromCentavos(centavos: number): string {
  const sign = centavos < 0 ? "-" : "";
  const absolute = Math.abs(centavos);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

// Rounds half up to the nearest centavo, used for percentages such as the deposit.
export function percentOf(centavos: number, percent: number): number {
  return Math.round((centavos * percent) / 100);
}

// Accepts "1500", "1500.5" or "1500.50" and gives "1500.50". Negative values and more than two decimals fail.
export const moneySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .refine((value) => MONEY_PATTERN.test(value), "Use an amount such as 1500 or 1500.50")
  .transform((value) => fromCentavos(toCentavos(value)));

export const positiveMoneySchema = moneySchema.refine(
  (value) => toCentavos(value) > 0,
  "The amount must be above zero",
);
