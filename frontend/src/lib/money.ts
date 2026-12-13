// Money arrives from the API as DECIMAL strings such as `1500.50`. Sums and differences are worked out in whole
// centavos, so no floating point rounding can creep in.
export function toCentavos(amount: string): number {
  const [pesos = "0", centavos = ""] = amount.split(".");
  const sign = pesos.startsWith("-") ? -1 : 1;
  return sign * (Math.abs(Number(pesos)) * 100 + Number(centavos.padEnd(2, "0").slice(0, 2)));
}

export function fromCentavos(centavos: number): string {
  const sign = centavos < 0 ? "-" : "";
  const whole = Math.abs(centavos);
  return `${sign}${Math.floor(whole / 100)}.${String(whole % 100).padStart(2, "0")}`;
}
