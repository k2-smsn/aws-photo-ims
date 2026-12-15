import type { ReactNode } from "react";
import { formatDate, formatDateTime, formatMoney } from "../lib/format.ts";
import { refundedTotal } from "../lib/refunds.ts";
import type { InvoiceDetail } from "../lib/transaction-types.ts";
import { Card, StatusBadge } from "./ui.tsx";

// The invoice with its items, totals and payment history, as both customers and staff see it.
export function InvoiceCard({ detail, children }: { detail: InvoiceDetail; children?: ReactNode }) {
  const { invoice, items, payments, business } = detail;
  const refunded = refundedTotal(detail.refundTickets);
  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-display text-lg font-semibold text-snow-900">{business.name}</p>
          <p className="mb-2 text-sm text-snow-500">
            Questions? Write to{" "}
            <a href={`mailto:${business.supportEmail}`} className="link">
              {business.supportEmail}
            </a>
          </p>
          <h2 className="text-lg font-semibold">Invoice {invoice.InvoiceNumber}</h2>
          <p className="text-sm text-snow-500">
            Issued {formatDateTime(invoice.IssuedAt)}
            {invoice.DueAt && `, due ${formatDate(invoice.DueAt)}`}
          </p>
        </div>
        <StatusBadge status={invoice.InvoiceStatus} />
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-snow-500">
          <tr>
            <th className="py-1">Item</th>
            <th className="py-1 text-right">Qty</th>
            <th className="py-1 text-right">Unit price</th>
            <th className="py-1 text-right">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.InvoiceItemID}>
              <td className="py-1">{item.ItemDescription}</td>
              <td className="py-1 text-right">{item.Quantity}</td>
              <td className="py-1 text-right">{formatMoney(item.UnitPrice)}</td>
              <td className="py-1 text-right">{formatMoney(item.Subtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto grid max-w-xs grid-cols-2 gap-1 text-sm">
        <dt className="text-snow-500">Total</dt>
        <dd className="text-right">{formatMoney(invoice.TotalAmount)}</dd>
        <dt className="text-snow-500">Deposit required</dt>
        <dd className="text-right">{formatMoney(invoice.RequiredDepositAmount)}</dd>
        <dt className="text-snow-500">Paid</dt>
        <dd className="text-right">{formatMoney(invoice.AmountPaid)}</dd>
        <dt className="font-semibold">Balance due</dt>
        <dd className="text-right font-semibold">{formatMoney(invoice.BalanceDue)}</dd>
        {refunded !== "0.00" && (
          <>
            <dt className="text-snow-500">Refunded</dt>
            <dd className="text-right">{formatMoney(refunded)}</dd>
          </>
        )}
      </dl>
      {children}
      <div>
        <h3 className="mb-2 font-semibold">Payments</h3>
        {payments.length === 0 ? (
          <p className="text-sm text-snow-500">No payments yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {payments.map((payment) => (
              <li key={payment.PaymentID} className="flex justify-between gap-4">
                <span>
                  {payment.PaymentMethod === "CASH" ? "Cash" : "Online"}{" "}
                  {payment.PaymentReference ? `(${payment.PaymentReference})` : ""}
                  <span className="block text-xs text-snow-500">
                    {formatDateTime(payment.PaidAt ?? payment.CreatedAt)}
                  </span>
                </span>
                <span className="text-right">
                  {formatMoney(payment.PaymentAmount)}
                  <span className="block text-xs text-snow-500">{payment.PaymentStatus}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
