import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { InvoiceCard } from "../../components/InvoiceCard.tsx";
import { ErrorAlert, PageTitle } from "../../components/ui.tsx";
import type { InvoiceDetail } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function InvoicePage() {
  const { id } = useParams();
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
      <InvoiceCard detail={detail.data} />
    </div>
  );
}
