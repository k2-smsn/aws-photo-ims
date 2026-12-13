import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../../api/client.ts";
import { InvoiceCard } from "../../components/InvoiceCard.tsx";
import { PayInvoice } from "../../components/PayInvoice.tsx";
import { RefundSection } from "../../components/RefundSection.tsx";
import { Alert, ErrorAlert, PageTitle } from "../../components/ui.tsx";
import type { InvoiceDetail } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function InvoicePage() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const detail = useAsync(() => api.get<InvoiceDetail>(`/invoices/${id}`), [id]);

  if (detail.error) return <ErrorAlert error={detail.error} />;
  if (!detail.data) return <p className="text-gray-500">Loading...</p>;
  const { invoice, transaction } = detail.data;

  return (
    <div className="space-y-6">
      <Link to={`/bookings/${transaction.BookingID}`} className="text-sm text-blue-700 underline">
        Back to booking #{transaction.BookingID}
      </Link>
      <PageTitle>Invoice {invoice.InvoiceNumber}</PageTitle>
      {search.get("cancelled") && (
        <Alert kind="info">The online payment was cancelled. Nothing was charged.</Alert>
      )}
      <InvoiceCard detail={detail.data} />
      <PayInvoice detail={detail.data} onChange={detail.reload} />
      <RefundSection detail={detail.data} onChange={detail.reload} />
    </div>
  );
}
