import { useState } from "react";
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
import { isTestRefund } from "../../lib/refunds.ts";
import type { RefundTicket } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

// Refund tickets: approve or decline with a reason, then process the approved ones. Cash refunds need the receipt
// number of the hand-over; online refunds go through PayMongo, or are recorded as test refunds in test mode.
export function RefundsPage() {
  const [status, setStatus] = useState("PENDING");
  const tickets = useAsync(
    () => api.get<RefundTicket[]>(`/refund-tickets${status ? `?status=${status}` : ""}`),
    [status],
  );
  const action = useSubmit();
  const [message, setMessage] = useState("");

  async function post(ticket: RefundTicket, verb: string, body: object, done: string) {
    if (await action.run(() => api.post(`/refund-tickets/${ticket.RefundTicketID}/${verb}`, body))) {
      setMessage(done);
      await tickets.reload();
    }
  }

  function review(ticket: RefundTicket, verb: "approve" | "reject") {
    const reviewReason = window.prompt(
      verb === "approve" ? "Note for the customer:" : "Reason for declining:",
    );
    if (reviewReason)
      void post(
        ticket,
        verb,
        { reviewReason },
        `Ticket #${ticket.RefundTicketID} ${verb === "approve" ? "approved" : "declined"}.`,
      );
  }

  function process(ticket: RefundTicket) {
    if (ticket.PaymentMethod === "CASH") {
      const receiptNumber = window.prompt("Receipt number of the cash hand-over:");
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
      <Table headers={["Ticket", "Customer", "Payment", "Amount", "Reason", "Status", ""]}>
        {tickets.data?.map((ticket) => (
          <tr key={ticket.RefundTicketID}>
            <Td>
              #{ticket.RefundTicketID}
              <Link
                to={`/staff/transactions/${ticket.TransactionID}`}
                className="block text-xs text-blue-700 underline"
              >
                {ticket.InvoiceNumber}
              </Link>
            </Td>
            <Td>{ticket.CustomerName}</Td>
            <Td>
              {ticket.PaymentMethod === "CASH" ? "Cash" : "Online"} {formatMoney(ticket.PaymentAmount)}
              <span className="block text-xs text-gray-500">{ticket.PaymentReference}</span>
            </Td>
            <Td>{formatMoney(ticket.RequestedAmount)}</Td>
            <Td className="max-w-xs">
              {ticket.RequestReason}
              <span className="block text-xs text-gray-500">{formatDateTime(ticket.RequestedAt)}</span>
            </Td>
            <Td>
              <StatusBadge
                status={ticket.RefundStatus ? `REFUND_${ticket.RefundStatus}` : ticket.TicketStatus}
              />
              {ticket.RefundReference && (
                <span className="block text-xs text-gray-500">
                  {ticket.RefundReference} {isTestRefund(ticket) && "(test mode)"}
                </span>
              )}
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
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
