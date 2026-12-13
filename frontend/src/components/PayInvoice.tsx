import { useState } from "react";
import { Form } from "./form.tsx";
import { api } from "../api/client.ts";
import { formatDateTime, formatMoney } from "../lib/format.ts";
import { fromCentavos, toCentavos } from "../lib/money.ts";
import type { InvoiceDetail } from "../lib/transaction-types.ts";
import { useSubmit } from "../lib/useSubmit.ts";
import { Alert, Button, Card, ErrorAlert, Field, Input, StatusBadge, TextArea } from "./ui.tsx";

// The customer's ways to pay an invoice: online through PayMongo for the deposit or the balance, or cash through a
// payment ticket that the studio accepts and resolves.
export function PayInvoice({ detail, onChange }: { detail: InvoiceDetail; onChange: () => Promise<void> }) {
  const { invoice, transaction, tickets } = detail;
  const open =
    ["UNPAID", "PARTIALLY_PAID"].includes(invoice.InvoiceStatus) &&
    transaction.TransactionStatus !== "CANCELLED";
  const depositOwed = toCentavos(invoice.RequiredDepositAmount) - toCentavos(invoice.AmountPaid);

  return (
    <div className="space-y-6">
      {open && (
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold">Pay this invoice</h2>
          <OnlinePayment
            invoiceId={invoice.InvoiceID}
            depositOwed={depositOwed}
            balance={invoice.BalanceDue}
          />
          <CashTicketForm invoiceId={invoice.InvoiceID} balance={invoice.BalanceDue} onOpened={onChange} />
        </Card>
      )}
      {tickets.length > 0 && <TicketList tickets={tickets} onChange={onChange} />}
    </div>
  );
}

function OnlinePayment({
  invoiceId,
  depositOwed,
  balance,
}: {
  invoiceId: number;
  depositOwed: number;
  balance: string;
}) {
  const action = useSubmit();

  async function pay(type: "deposit" | "balance") {
    const started = await action.run(() =>
      api.post<{ checkoutUrl: string }>(`/invoices/${invoiceId}/checkout`, { type }),
    );
    if (started) window.location.assign(started.checkoutUrl);
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-snow-600">
        Pay online by card, GCash, Maya, GrabPay or QR Ph through PayMongo.
      </p>
      <ErrorAlert error={action.error} />
      <div className="flex flex-wrap gap-2">
        {depositOwed > 0 && (
          <Button disabled={action.pending} onClick={() => pay("deposit")}>
            Pay deposit ({formatMoney(fromCentavos(depositOwed))})
          </Button>
        )}
        <Button variant="secondary" disabled={action.pending} onClick={() => pay("balance")}>
          Pay full balance ({formatMoney(balance)})
        </Button>
      </div>
    </div>
  );
}

function CashTicketForm({
  invoiceId,
  balance,
  onOpened,
}: {
  invoiceId: number;
  balance: string;
  onOpened: () => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const action = useSubmit();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (
      await action.run(() =>
        api.post(`/invoices/${invoiceId}/payment-tickets`, { amount, note: note || null }),
      )
    ) {
      setDone(true);
      setAmount("");
      setNote("");
      await onOpened();
    }
  }

  return (
    <Form error={action.error} onSubmit={submit} className="space-y-3 border-t border-snow-200 pt-4">
      <p className="text-sm text-snow-600">
        Paying in cash at the studio? Open a cash payment ticket; staff will accept it and give you a receipt.
      </p>
      {done && <Alert kind="success">Cash payment ticket opened.</Alert>}
      <ErrorAlert error={action.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount (PHP)" hint={`Up to ${formatMoney(balance)}`}>
          <Input
            name="amount"
            inputMode="decimal"
            required
            pattern="\d+(\.\d{1,2})?"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Note (optional)">
          <TextArea
            name="note"
            rows={1}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
      <Button type="submit" variant="secondary" disabled={action.pending}>
        Open cash payment ticket
      </Button>
    </Form>
  );
}

function TicketList({
  tickets,
  onChange,
}: {
  tickets: InvoiceDetail["tickets"];
  onChange: () => Promise<void>;
}) {
  const action = useSubmit();

  async function cancel(ticketId: number) {
    if (await action.run(() => api.post(`/payment-tickets/${ticketId}/cancel`))) await onChange();
  }

  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">Cash payment tickets</h2>
      <ErrorAlert error={action.error} />
      <ul className="space-y-2 text-sm">
        {tickets.map((ticket) => (
          <li key={ticket.PaymentTicketID} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {formatMoney(ticket.Amount)}{" "}
              <span className="text-snow-500">opened {formatDateTime(ticket.CreatedAt)}</span>
              {ticket.AcceptedByName && (
                <span className="block text-xs text-snow-500">Accepted by {ticket.AcceptedByName}</span>
              )}
            </span>
            <span className="flex items-center gap-2">
              <StatusBadge status={ticket.TicketStatus} />
              {ticket.TicketStatus === "OPEN" && (
                <Button
                  variant="secondary"
                  disabled={action.pending}
                  onClick={() => cancel(ticket.PaymentTicketID)}
                >
                  Cancel
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
