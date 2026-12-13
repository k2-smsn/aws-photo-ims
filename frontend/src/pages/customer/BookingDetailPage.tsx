import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { CancellationCard } from "../../components/CancellationCard.tsx";
import { FeedbackCard } from "../../components/FeedbackCard.tsx";
import { CustomerDeliveries } from "../../components/CustomerDeliveries.tsx";
import { BookingSummary } from "../../components/booking/BookingSummary.tsx";
import { QuotationView } from "../../components/booking/QuotationView.tsx";
import { StatusTimeline } from "../../components/booking/StatusTimeline.tsx";
import { Alert, Button, Card, ErrorAlert, PageTitle } from "../../components/ui.tsx";
import { timeRange, type BookingDetail } from "../../lib/booking-types.ts";
import { formatDate, formatDateTime, formatMoney } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

const WITHDRAWABLE = ["PENDING_REVIEW", "SCHEDULE_PROPOSED", "AWAITING_QUOTATION", "QUOTATION_SENT"];

export function BookingDetailPage() {
  const { id } = useParams();
  const detail = useAsync(() => api.get<BookingDetail>(`/bookings/${id}`), [id]);
  const action = useSubmit();
  const [message, setMessage] = useState("");

  async function act(path: string, body: unknown, done: string) {
    setMessage("");
    if (await action.run(() => api.post(path, body))) {
      setMessage(done);
      await detail.reload();
    }
  }

  if (detail.error) return <ErrorAlert error={detail.error} />;
  if (!detail.data) return <p className="text-gray-500">Loading...</p>;
  const { booking, statusHistory, proposals, quotations, transaction, feedback } = detail.data;
  const pendingProposal = proposals.find((proposal) => proposal.ProposalStatus === "PENDING");
  const openQuotation = quotations.find((quotation) => quotation.QuotationStatus === "SENT");

  return (
    <div className="space-y-6">
      <Link to="/account" className="text-sm text-blue-700 underline">
        My bookings
      </Link>
      <PageTitle>Booking #{booking.BookingID}</PageTitle>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={action.error} />
      {booking.BookingStatus === "SCHEDULE_PROPOSED" && pendingProposal && (
        <Card className="space-y-3 border-amber-300">
          <h2 className="text-lg font-semibold">New schedule proposed</h2>
          <p className="text-sm">
            From {formatDate(pendingProposal.PreviousEventDate)},{" "}
            {timeRange(pendingProposal.PreviousStartTime, pendingProposal.PreviousEndTime)}
            <br />
            to{" "}
            <strong>
              {formatDate(pendingProposal.ProposedEventDate)},{" "}
              {timeRange(pendingProposal.ProposedStartTime, pendingProposal.ProposedEndTime)}
            </strong>
          </p>
          <div className="flex gap-2">
            <Button
              onClick={() =>
                act(`/bookings/${booking.BookingID}/schedule/respond`, { accept: true }, "Schedule accepted.")
              }
            >
              Accept
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                act(
                  `/bookings/${booking.BookingID}/schedule/respond`,
                  { accept: false },
                  "Schedule rejected.",
                )
              }
            >
              Reject
            </Button>
          </div>
        </Card>
      )}
      {booking.BookingStatus === "QUOTATION_SENT" && openQuotation && (
        <Card className="space-y-3 border-amber-300">
          <h2 className="text-lg font-semibold">Your quotation</h2>
          <QuotationView quotation={openQuotation}>
            <Button
              onClick={() =>
                act(
                  `/bookings/${booking.BookingID}/quotations/${openQuotation.QuotationID}/respond`,
                  { accept: true },
                  "Quotation accepted.",
                )
              }
            >
              Accept quotation
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                const reason = window.prompt("Why are you rejecting it? (optional)");
                if (reason === null) return;
                void act(
                  `/bookings/${booking.BookingID}/quotations/${openQuotation.QuotationID}/respond`,
                  { accept: false, reason },
                  "Quotation rejected.",
                );
              }}
            >
              Reject
            </Button>
          </QuotationView>
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <BookingSummary booking={booking} />
          {booking.BookingStatus === "COMPLETED" && <CustomerDeliveries bookingId={booking.BookingID} />}
          {transaction?.TransactionStatus === "COMPLETED" && (
            <FeedbackCard
              transactionId={transaction.TransactionID}
              feedback={feedback}
              onSent={detail.reload}
            />
          )}
          {transaction && (
            <CancellationCard
              transactionId={transaction.TransactionID}
              transactionStatus={transaction.TransactionStatus}
              onChange={detail.reload}
            />
          )}
          {transaction && (
            <Card className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-sm">
                <p className="font-semibold">Invoice {transaction.InvoiceNumber}</p>
                <p>
                  Paid {formatMoney(transaction.AmountPaid)} of {formatMoney(transaction.TotalAmount)},
                  balance <strong>{formatMoney(transaction.BalanceDue)}</strong>
                </p>
                {booking.BookingStatus === "AWAITING_DEPOSIT" && booking.PaymentDeadline && (
                  <p className="text-amber-700">
                    Pay the deposit of {formatMoney(transaction.DepositRequired)} by{" "}
                    {formatDateTime(booking.PaymentDeadline)} to confirm the booking.
                  </p>
                )}
              </div>
              <Link to={`/invoices/${transaction.InvoiceID}`} className="text-blue-700 underline">
                View invoice
              </Link>
            </Card>
          )}
          {quotations.filter((quotation) => quotation !== openQuotation).length > 0 && (
            <Card className="space-y-3">
              <h2 className="text-lg font-semibold">Quotation history</h2>
              {quotations
                .filter((quotation) => quotation !== openQuotation)
                .map((quotation) => (
                  <QuotationView key={quotation.QuotationID} quotation={quotation} />
                ))}
            </Card>
          )}
          {WITHDRAWABLE.includes(booking.BookingStatus) && (
            <Button
              variant="danger"
              onClick={() => {
                if (window.confirm("Withdraw this booking?"))
                  void act(`/bookings/${booking.BookingID}/withdraw`, {}, "Booking withdrawn.");
              }}
            >
              Withdraw booking
            </Button>
          )}
        </div>
        <StatusTimeline history={statusHistory} />
      </div>
    </div>
  );
}
