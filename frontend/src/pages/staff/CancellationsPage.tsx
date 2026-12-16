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
import { formatDate, formatDateTime, formatMoney } from "../../lib/format.ts";
import type { CancellationRequest } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export function CancellationsPage() {
  const [status, setStatus] = useState("PENDING");
  const requests = useAsync(
    () => api.get<CancellationRequest[]>(`/cancellations${status ? `?status=${status}` : ""}`),
    [status],
  );
  const action = useSubmit();
  const dialog = useDialog();
  const [message, setMessage] = useState("");

  async function decide(request: CancellationRequest, verb: "approve" | "reject") {
    const reviewReason = await dialog.prompt({
      title: verb === "approve" ? "Approve the cancellation" : "Decline the cancellation",
      label: verb === "approve" ? "Note for the customer (optional)" : "Reason for declining",
      maxLength: 1000,
      multiline: true,
      required: verb === "reject",
      confirmLabel: verb === "approve" ? "Approve and cancel booking" : "Decline request",
      danger: verb === "approve",
    });
    if (reviewReason === null || (verb === "reject" && !reviewReason)) return;
    const body = { reviewReason: reviewReason || null };
    if (await action.run(() => api.post(`/cancellations/${request.CancellationRequestID}/${verb}`, body))) {
      setMessage(
        `Request #${request.CancellationRequestID} ${verb === "approve" ? "approved; the booking is cancelled" : "declined"}.`,
      );
      await requests.reload();
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle>Cancellation requests</PageTitle>
      <p className="text-sm text-snow-600">
        Approving cancels the job and booking. The invoice is voided only if nothing was paid; otherwise the
        customer asks for refunds.
      </p>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={requests.error ?? action.error} />
      <Select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"].map((name) => (
          <option key={name}>{name}</option>
        ))}
      </Select>
      <Table headers={["Booking", "Customer", "Reason", "Paid", "Status", ""]} loading={requests.loading}>
        {requests.data?.map((request) => (
          <tr key={request.CancellationRequestID}>
            <Td>
              <Link to={`/staff/transactions/${request.TransactionID}`} className="link">
                {request.ServiceNameSnapshot ?? "Custom request"}
              </Link>
              <span className="block text-xs text-snow-500">
                {request.EventType}, {formatDate(request.EventDate)}
              </span>
            </Td>
            <Td>{request.CustomerName}</Td>
            <Td className="max-w-xs">
              {request.RequestReason}
              <span className="block text-xs text-snow-500">{formatDateTime(request.RequestedAt)}</span>
            </Td>
            <Td>{formatMoney(request.AmountPaid)}</Td>
            <Td>
              <StatusBadge status={request.RequestStatus} />
              {request.ReviewReason && (
                <span className="block text-xs text-snow-500">{request.ReviewReason}</span>
              )}
            </Td>
            <Td className="space-x-2 whitespace-nowrap">
              {request.RequestStatus === "PENDING" && (
                <>
                  <Button disabled={action.pending} onClick={() => decide(request, "approve")}>
                    Approve
                  </Button>
                  <Button
                    variant="danger"
                    disabled={action.pending}
                    onClick={() => decide(request, "reject")}
                  >
                    Decline
                  </Button>
                </>
              )}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
