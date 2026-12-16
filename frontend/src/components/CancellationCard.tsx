import { api } from "../api/client.ts";
import { useDialog } from "./dialog-context.ts";
import { formatDateTime } from "../lib/format.ts";
import type { CancellationRequest } from "../lib/transaction-types.ts";
import { useAsync } from "../lib/useAsync.ts";
import { useSubmit } from "../lib/useSubmit.ts";
import { Button, Card, ErrorAlert, StatusBadge } from "./ui.tsx";

// Lets the customer ask to cancel a deal that is not finished, and shows earlier requests with the studio's answer.
export function CancellationCard({
  transactionId,
  transactionStatus,
  onChange,
}: {
  transactionId: number;
  transactionStatus: string;
  onChange: () => Promise<void>;
}) {
  const requests = useAsync(() => api.get<CancellationRequest[]>("/cancellations/mine"));
  const action = useSubmit();
  const dialog = useDialog();
  const mine = requests.data?.filter((request) => request.TransactionID === transactionId) ?? [];
  const pending = mine.some((request) => request.RequestStatus === "PENDING");
  const open = !["COMPLETED", "CANCELLED"].includes(transactionStatus);
  if (!open && mine.length === 0) return null;

  async function ask() {
    const reason = await dialog.prompt({
      title: "Request a cancellation",
      label: "Why do you want to cancel this booking?",
      maxLength: 1000,
      multiline: true,
      required: true,
      confirmLabel: "Send request",
    });
    if (
      reason &&
      (await action.run(() => api.post(`/transactions/${transactionId}/cancellations`, { reason })))
    ) {
      await requests.reload();
    }
  }

  async function withdraw(requestId: number) {
    if (await action.run(() => api.post(`/cancellations/${requestId}/withdraw`))) await requests.reload();
  }

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Cancellation</h2>
      <ErrorAlert error={requests.error ?? action.error} />
      {open && !pending && (
        <Button variant="danger" disabled={action.pending} onClick={ask}>
          Request cancellation
        </Button>
      )}
      <ul className="space-y-2 text-sm">
        {mine.map((request) => (
          <li key={request.CancellationRequestID} className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span>
                {request.RequestReason}
                <span className="block text-xs text-snow-500">{formatDateTime(request.RequestedAt)}</span>
              </span>
              <span className="flex items-center gap-2">
                <StatusBadge status={request.RequestStatus} />
                {request.RequestStatus === "PENDING" && (
                  <Button variant="secondary" onClick={() => withdraw(request.CancellationRequestID)}>
                    Withdraw
                  </Button>
                )}
              </span>
            </div>
            {request.ReviewReason && <p className="text-snow-600">Studio: {request.ReviewReason}</p>}
            {request.RequestStatus === "APPROVED" && (
              <button type="button" className="link" onClick={() => void onChange()}>
                Refresh booking
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
