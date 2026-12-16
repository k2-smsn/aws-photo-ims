import { api } from "../api/client.ts";
import { useDialog } from "./dialog-context.ts";
import { formatDateTime, formatMoney } from "../lib/format.ts";
import { isTestRefund, refundProgressNote } from "../lib/refunds.ts";
import type { InvoiceDetail, RefundTicket } from "../lib/transaction-types.ts";
import { useSubmit } from "../lib/useSubmit.ts";
import { Button, Card, ErrorAlert, StatusBadge } from "./ui.tsx";

// The customer's refund requests for an invoice: one button per paid payment, and the tickets with their refunds.
export function RefundSection({
  detail,
  onChange,
}: {
  detail: InvoiceDetail;
  onChange: () => Promise<void>;
}) {
  const action = useSubmit();
  const dialog = useDialog();
  const paid = detail.payments.filter((payment) => payment.PaymentStatus === "PAID");
  if (paid.length === 0 && detail.refundTickets.length === 0) return null;

  async function ask(paymentId: number) {
    const amount = await dialog.prompt({
      title: "Request a refund",
      label: "Amount to refund (PHP)",
      maxLength: 12,
      inputMode: "decimal",
      pattern: "\\d+(\\.\\d{1,2})?",
      hint: "Up to the amount of this payment, such as 1500.00.",
      required: true,
      confirmLabel: "Next",
    });
    if (!amount) return;
    const reason = await dialog.prompt({
      title: "Request a refund",
      label: "Why do you need this refund?",
      maxLength: 1000,
      multiline: true,
      required: true,
      confirmLabel: "Send request",
    });
    if (!reason) return;
    const body = { transactionId: detail.transaction.TransactionID, paymentId, amount, reason };
    if (await action.run(() => api.post("/refund-tickets", body))) await onChange();
  }

  async function withdraw(ticketId: number) {
    if (await action.run(() => api.post(`/refund-tickets/${ticketId}/withdraw`))) await onChange();
  }

  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Refunds</h2>
      <ErrorAlert error={action.error} />
      <ul className="space-y-2 text-sm">
        {paid.map((payment) => (
          <li key={payment.PaymentID} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {payment.PaymentMethod === "CASH" ? "Cash" : "Online"} payment of{" "}
              {formatMoney(payment.PaymentAmount)}
            </span>
            <Button variant="secondary" disabled={action.pending} onClick={() => ask(payment.PaymentID)}>
              Request refund
            </Button>
          </li>
        ))}
      </ul>
      {detail.refundTickets.length > 0 && (
        <RefundTickets tickets={detail.refundTickets} onWithdraw={withdraw} />
      )}
    </Card>
  );
}

export function RefundTickets({
  tickets,
  onWithdraw,
}: {
  tickets: RefundTicket[];
  onWithdraw?: (ticketId: number) => void;
}) {
  return (
    <ul className="space-y-3 border-t border-snow-200 pt-3 text-sm">
      {tickets.map((ticket) => (
        <li key={ticket.RefundTicketID} className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {formatMoney(ticket.RequestedAmount)} from payment #{ticket.PaymentID}
              <span className="block text-xs text-snow-500">
                Requested {formatDateTime(ticket.RequestedAt)}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <StatusBadge
                status={ticket.RefundStatus ? `REFUND_${ticket.RefundStatus}` : ticket.TicketStatus}
              />
              {onWithdraw && ticket.TicketStatus === "PENDING" && (
                <Button variant="secondary" onClick={() => onWithdraw(ticket.RefundTicketID)}>
                  Withdraw
                </Button>
              )}
            </span>
          </div>
          {ticket.ReviewReason && <p className="text-snow-600">Studio: {ticket.ReviewReason}</p>}
          {ticket.RefundReference && (
            <p className="text-snow-600">
              Reference {ticket.RefundReference}
              {isTestRefund(ticket) && (
                <span className="ml-2 rounded bg-glow-100 px-1 text-glow-800">test mode</span>
              )}
            </p>
          )}
          {refundProgressNote(ticket, "customer") && (
            <p className="text-snow-600">{refundProgressNote(ticket, "customer")}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
