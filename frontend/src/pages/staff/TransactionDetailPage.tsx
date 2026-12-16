import { useState } from "react";
import { useDialog } from "../../components/dialog-context.ts";
import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { InvoiceCard } from "../../components/InvoiceCard.tsx";
import { Alert, Button, Card, ErrorAlert, PageTitle, StatusBadge } from "../../components/ui.tsx";
import { timeRange } from "../../lib/booking-types.ts";
import { formatDate, formatDateTime, formatMoney } from "../../lib/format.ts";
import type { InvoiceDetail, TransactionDetail } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export function TransactionDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const detail = useAsync(() => api.get<TransactionDetail>(`/transactions/${id}`), [id]);
  const invoiceId = detail.data?.transaction.InvoiceID;
  const invoice = useAsync(
    () => (invoiceId ? api.get<InvoiceDetail>(`/invoices/${invoiceId}`) : Promise.resolve(undefined)),
    [invoiceId],
  );
  const action = useSubmit();
  const dialog = useDialog();
  const [message, setMessage] = useState("");

  async function voidInvoice() {
    const reason = await dialog.prompt({
      title: "Void this unpaid invoice",
      label: "Reason for voiding",
      maxLength: 500,
      hint: "The booking will be cancelled.",
      multiline: true,
      required: true,
      confirmLabel: "Void invoice",
      danger: true,
    });
    if (!reason || !invoiceId) return;
    if (await action.run(() => api.post(`/invoices/${invoiceId}/void`, { reason }))) {
      setMessage("Invoice voided and booking cancelled.");
      await Promise.all([detail.reload(), invoice.reload()]);
    }
  }

  if (detail.error) return <ErrorAlert error={detail.error} />;
  if (!detail.data) return <p className="text-snow-500">Loading...</p>;
  const { transaction, statusHistory } = detail.data;
  const canVoid =
    can("invoice.manage") && transaction.InvoiceStatus === "UNPAID" && transaction.AmountPaid === "0.00";

  return (
    <div className="space-y-6">
      <Link to="/staff/transactions" className="text-sm link">
        All transactions
      </Link>
      <PageTitle>Job #{transaction.TransactionID}</PageTitle>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={action.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <div className="mb-3 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold">
                  {transaction.ServiceNameSnapshot ?? "Custom request"}
                </h2>
                <Link to={`/staff/bookings/${transaction.BookingID}`} className="text-sm link">
                  Booking #{transaction.BookingID}
                </Link>
                <Link to={`/staff/jobs/${transaction.TransactionID}`} className="ml-3 text-sm link">
                  Job page
                </Link>
              </div>
              <StatusBadge status={transaction.TransactionStatus} />
            </div>
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <Row label="Customer" value={transaction.CustomerName} />
              <Row label="Assigned to" value={transaction.EmployeeName ?? "Unassigned"} />
              <Row label="Event" value={`${transaction.EventType}, ${formatDate(transaction.EventDate)}`} />
              <Row
                label="Time"
                value={timeRange(transaction.PreferredStartTime, transaction.PreferredEndTime)}
              />
              <Row label="Location" value={transaction.EventLocation} />
              <Row label="Agreed price" value={formatMoney(transaction.AgreedPrice)} />
              <Row label="Deposit" value={formatMoney(transaction.DepositRequired)} />
              <Row label="Deposit deadline" value={formatDateTime(transaction.DepositDeadline)} />
            </dl>
          </Card>
          {invoice.data && (
            <InvoiceCard detail={invoice.data}>
              {canVoid && (
                <Button variant="danger" onClick={voidInvoice}>
                  Void unpaid invoice
                </Button>
              )}
            </InvoiceCard>
          )}
        </div>
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Job history</h2>
          <ol className="space-y-3 border-l border-snow-200 pl-4 text-sm">
            {statusHistory.map((row) => (
              <li key={row.StatusHistoryID}>
                <p className="font-medium">{row.NewStatus.replaceAll("_", " ")}</p>
                <p className="text-snow-500">
                  {formatDateTime(row.UpdatedAt)}{" "}
                  {row.UpdatedByEmail ? `by ${row.UpdatedByEmail}` : "by the system"}
                </p>
                {row.Reason && <p>{row.Reason}</p>}
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-snow-500">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
