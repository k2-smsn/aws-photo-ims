import { useState } from "react";
import { useDialog } from "../../components/dialog-context.ts";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import {
  Alert,
  Button,
  ErrorAlert,
  PageTitle,
  Select,
  StatusBadge,
  Table,
  Td,
} from "../../components/ui.tsx";
import { formatDateTime, formatMoney } from "../../lib/format.ts";
import { isTestRefund, refundProgressNote } from "../../lib/refunds.ts";
import type { RefundTicket } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

// Refund tickets: approve or decline with a reason, then process the approved ones. Cash refunds need the receipt
// number of the hand-over; online refunds go through PayMongo, or are recorded as test refunds in test mode. A
// failed online refund can be retried, or paid out in cash instead with the receipt number.
export function RefundsPage() {
  const [status, setStatus] = useState("PENDING");
  const tickets = useAsync(
    () => api.get<RefundTicket[]>(`/refund-tickets${status ? `?status=${status}` : ""}`),
    [status],
  );
  const action = useSubmit();
  const dialog = useDialog();
  const [message, setMessage] = useState("");

  async function post(ticket: RefundTicket, verb: string, body: object, done: string) {
    if (await action.run(() => api.post(`/refund-tickets/${ticket.RefundTicketID}/${verb}`, body))) {
      setMessage(done);
      await tickets.reload();
    }
  }

  async function review(ticket: RefundTicket, verb: "approve" | "reject") {
    const reviewReason = await dialog.prompt({
      title: verb === "approve" ? "Approve the refund" : "Decline the refund",
      label: verb === "approve" ? "Note for the customer" : "Reason for declining",
      maxLength: 1000,
      multiline: true,
      required: true,
      confirmLabel: verb === "approve" ? "Approve refund" : "Decline refund",
      danger: verb === "reject",
    });
    if (reviewReason)
      void post(
        ticket,
        verb,
        { reviewReason },
        `Ticket #${ticket.RefundTicketID} ${verb === "approve" ? "approved" : "declined"}.`,
      );
  }

  async function process(ticket: RefundTicket) {
    if (ticket.PaymentMethod === "CASH") {
      const receiptNumber = await dialog.prompt({
        title: "Record the cash refund",
        label: "Receipt number of the cash hand-over",
        maxLength: 100,
        required: true,
        confirmLabel: "Record refund",
      });
      if (receiptNumber)
        void post(
          ticket,
          "process",
          { receiptNumber },
          `Cash refund for ticket #${ticket.RefundTicketID} recorded.`,
        );
      return;
    }
    void post(ticket, "process", {}, `Refund for ticket #${ticket.RefundTicketID} processed.`);
  }

  async function payOutInCash(ticket: RefundTicket) {
    const receiptNumber = await dialog.prompt({
      title: "Refund in cash instead",
      label: "Receipt number of the cash hand-over",
      maxLength: 100,
      required: true,
      confirmLabel: "Record cash refund",
    });
    if (receiptNumber)
      void post(
        ticket,
        "process",
        { inCash: true, receiptNumber },
        `Ticket #${ticket.RefundTicketID} refunded in cash instead.`,
      );
  }

  return (
    <div className="space-y-6">
      <PageTitle>Refund tickets</PageTitle>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={tickets.error ?? action.error} />
      <Select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"].map((name) => (
          <option key={name}>{name}</option>
        ))}
      </Select>
      <Table
        headers={["Ticket", "Customer", "Payment", "Amount", "Reason", "Status", ""]}
        loading={tickets.loading}
      >
        {tickets.data?.map((ticket) => (
          <tr key={ticket.RefundTicketID}>
            <Td>
              #{ticket.RefundTicketID}
              <Link to={`/staff/transactions/${ticket.TransactionID}`} className="block text-xs link">
                {ticket.InvoiceNumber}
              </Link>
            </Td>
            <Td>{ticket.CustomerName}</Td>
            <Td>
              {ticket.PaymentMethod === "CASH" ? "Cash" : "Online"} {formatMoney(ticket.PaymentAmount)}
              <span className="block text-xs text-snow-500">{ticket.PaymentReference}</span>
            </Td>
            <Td>{formatMoney(ticket.RequestedAmount)}</Td>
            <Td className="max-w-xs">
              {ticket.RequestReason}
              <span className="block text-xs text-snow-500">{formatDateTime(ticket.RequestedAt)}</span>
            </Td>
            <Td>
              <StatusBadge
                status={ticket.RefundStatus ? `REFUND_${ticket.RefundStatus}` : ticket.TicketStatus}
              />
              {ticket.RefundReference && (
                <span className="block text-xs text-snow-500">
                  {ticket.RefundReference} {isTestRefund(ticket) && "(test mode)"}
                </span>
              )}
              <ProgressNote ticket={ticket} />
            </Td>
            <Td className="space-x-2 whitespace-nowrap">
              {ticket.TicketStatus === "PENDING" && (
                <>
                  <Button disabled={action.pending} onClick={() => review(ticket, "approve")}>
                    Approve
                  </Button>
                  <Button variant="danger" disabled={action.pending} onClick={() => review(ticket, "reject")}>
                    Decline
                  </Button>
                </>
              )}
              {ticket.TicketStatus === "APPROVED" &&
                (ticket.RefundID === null || ticket.RefundStatus === "FAILED") && (
                  <Button disabled={action.pending} onClick={() => process(ticket)}>
                    {ticket.RefundStatus === "FAILED" ? "Retry refund" : "Process refund"}
                  </Button>
                )}
              {ticket.TicketStatus === "APPROVED" &&
                ticket.RefundStatus === "FAILED" &&
                ticket.PaymentMethod === "PAYMONGO" && (
                  <Button variant="secondary" disabled={action.pending} onClick={() => payOutInCash(ticket)}>
                    Refund in cash
                  </Button>
                )}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

function ProgressNote({ ticket }: { ticket: RefundTicket }) {
  const note = refundProgressNote(ticket, "staff");
  if (!note) return null;
  const tone = ticket.RefundStatus === "FAILED" ? "text-red-700" : "text-snow-500";
  return <span className={`block max-w-xs text-xs ${tone}`}>{note}</span>;
}
