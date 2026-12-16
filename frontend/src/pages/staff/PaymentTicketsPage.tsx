import { useState } from "react";
import { useDialog, type Dialogs } from "../../components/dialog-context.ts";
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
import type { PaymentTicket } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

const TICKET_STATUSES = ["OPEN", "ACCEPTED", "RESOLVED", "REJECTED", "CANCELLED"];

// Cash payment tickets for staff: accept a ticket, then resolve it with the receipt number once the cash is in
// hand, which records the payment on the invoice.
export function PaymentTicketsPage() {
  const [status, setStatus] = useState("OPEN");
  const tickets = useAsync(
    () => api.get<PaymentTicket[]>(`/payment-tickets${status ? `?status=${status}` : ""}`),
    [status],
  );
  const action = useSubmit();
  const dialog = useDialog();
  const [message, setMessage] = useState("");

  async function act(ticketId: number, verb: "accept" | "resolve" | "reject") {
    const body = await askFor(dialog, verb);
    if (body === null) return;
    if (await action.run(() => api.post(`/payment-tickets/${ticketId}/${verb}`, body))) {
      setMessage(
        `Ticket #${ticketId} ${verb === "accept" ? "accepted" : verb === "resolve" ? "resolved, payment recorded" : "rejected"}.`,
      );
      await tickets.reload();
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle>Cash payment tickets</PageTitle>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={tickets.error ?? action.error} />
      <Select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {TICKET_STATUSES.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </Select>
      <Table
        headers={["Ticket", "Customer", "Invoice", "Amount", "Status", "Note", ""]}
        loading={tickets.loading}
      >
        {tickets.data?.map((ticket) => (
          <tr key={ticket.PaymentTicketID}>
            <Td>
              #{ticket.PaymentTicketID}
              <span className="block text-xs text-snow-500">{formatDateTime(ticket.CreatedAt)}</span>
            </Td>
            <Td>{ticket.CustomerName}</Td>
            <Td>
              {ticket.InvoiceNumber}
              <span className="block text-xs text-snow-500">Balance {formatMoney(ticket.BalanceDue)}</span>
            </Td>
            <Td>{formatMoney(ticket.Amount)}</Td>
            <Td>
              <StatusBadge status={ticket.TicketStatus} />
              {ticket.AcceptedByName && (
                <span className="block text-xs text-snow-500">by {ticket.AcceptedByName}</span>
              )}
            </Td>
            <Td>{ticket.CustomerNote}</Td>
            <Td className="space-x-2 whitespace-nowrap">
              {ticket.TicketStatus === "OPEN" && (
                <Button disabled={action.pending} onClick={() => act(ticket.PaymentTicketID, "accept")}>
                  Accept
                </Button>
              )}
              {ticket.TicketStatus === "ACCEPTED" && (
                <Button disabled={action.pending} onClick={() => act(ticket.PaymentTicketID, "resolve")}>
                  Cash received
                </Button>
              )}
              {["OPEN", "ACCEPTED"].includes(ticket.TicketStatus) && (
                <Button
                  variant="danger"
                  disabled={action.pending}
                  onClick={() => act(ticket.PaymentTicketID, "reject")}
                >
                  Reject
                </Button>
              )}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

// Gives the request body for the action, or null when the person cancelled the prompt.
async function askFor(dialog: Dialogs, verb: "accept" | "resolve" | "reject"): Promise<object | null> {
  if (verb === "accept") return {};
  const answer = await dialog.prompt(
    verb === "resolve"
      ? {
          title: "Record the cash payment",
          label: "Official receipt number",
          maxLength: 100,
          required: true,
          confirmLabel: "Resolve",
        }
      : {
          title: "Reject the ticket",
          label: "Reason for rejecting",
          maxLength: 500,
          multiline: true,
          required: true,
          confirmLabel: "Reject ticket",
          danger: true,
        },
  );
  if (!answer) return null;
  return verb === "resolve" ? { receiptNumber: answer } : { reason: answer };
}
