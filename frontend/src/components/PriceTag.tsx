import { formatMoney } from "../lib/format.ts";

// A FIXED price is the exact price. A STARTING_AT price is the lowest price, and a quotation sets the final one.
export function PriceTag({ price, pricingType }: { price: string; pricingType: "FIXED" | "STARTING_AT" }) {
  return (
    <span className="font-semibold">
      {pricingType === "STARTING_AT" ? `Starts at ${formatMoney(price)}` : formatMoney(price)}
    </span>
  );
}
