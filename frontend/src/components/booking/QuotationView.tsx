import type { ReactNode } from "react";
import { formatDateTime, formatMoney } from "../../lib/format.ts";
import type { Quotation } from "../../lib/booking-types.ts";
import { StatusBadge } from "../ui.tsx";

export function QuotationView({ quotation, children }: { quotation: Quotation; children?: ReactNode }) {
  return (
    <div className="rounded-md border border-gray-200 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-medium">
          {quotation.QuotationNumber}{" "}
          <span className="text-sm text-gray-500">version {quotation.VersionNumber}</span>
        </p>
        <StatusBadge status={quotation.QuotationStatus} />
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-gray-500">
          <tr>
            <th className="py-1">Item</th>
            <th className="py-1 text-right">Qty</th>
            <th className="py-1 text-right">Unit price</th>
            <th className="py-1 text-right">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {quotation.items.map((item) => (
            <tr key={item.QuotationItemID}>
              <td className="py-1">{item.ItemDescription}</td>
              <td className="py-1 text-right">{item.Quantity}</td>
              <td className="py-1 text-right">{formatMoney(item.UnitPrice)}</td>
              <td className="py-1 text-right">{formatMoney(item.Subtotal)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="pt-2" colSpan={3}>
              Total
            </td>
            <td className="pt-2 text-right">{formatMoney(quotation.TotalAmount)}</td>
          </tr>
        </tfoot>
      </table>
      {quotation.ValidUntil && (
        <p className="mt-2 text-xs text-gray-500">Valid until {formatDateTime(quotation.ValidUntil)}</p>
      )}
      {children && <div className="mt-3 flex gap-2">{children}</div>}
    </div>
  );
}
