import { formatMoney } from "../lib/format.ts";
import { toCentavos } from "../lib/money.ts";
import type { RevenueMonth } from "../lib/report-types.ts";

// Net revenue per month as horizontal bars: one series in the glacier blue, bars at most 24px thick with a rounded end,
// the amount at the tip in text color, and the full breakdown on hover. A month with a net loss shows no bar,
// only its amount.
export function RevenueBars({ months }: { months: RevenueMonth[] }) {
  if (months.length === 0) return <p className="text-sm text-snow-500">No payments in this range.</p>;
  const largest = Math.max(1, ...months.map((month) => toCentavos(month.net)));
  return (
    <ul className="space-y-2" aria-label="Net revenue by month">
      {months.map((month) => {
        const width = (Math.max(0, toCentavos(month.net)) / largest) * 100;
        const detail = `${month.month}: payments ${formatMoney(month.payments)}, refunds ${formatMoney(month.refunds)}, net ${formatMoney(month.net)}`;
        return (
          <li key={month.month} className="group flex items-center gap-3 text-sm" title={detail}>
            <span className="w-16 shrink-0 text-snow-600">{month.month}</span>
            <span className="flex flex-1 items-center gap-2">
              <span
                className="h-5 max-h-6 rounded-r bg-glacier-500 group-hover:bg-glacier-600"
                style={{ width: `${Math.max(width, 0.5)}%` }}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap text-snow-900">{formatMoney(month.net)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
