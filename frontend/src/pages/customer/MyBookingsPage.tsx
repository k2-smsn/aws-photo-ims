import { Link } from "react-router";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { buttonClass, ErrorAlert, PageTitle, StatusBadge, Table, Td } from "../../components/ui.tsx";
import { bookingTitle, timeRange, type Booking } from "../../lib/booking-types.ts";
import { formatDate, formatMoney } from "../../lib/format.ts";
import type { Transaction } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function MyBookingsPage() {
  const { me } = useAuth();
  const bookings = useAsync(() => api.get<Booking[]>("/bookings/mine"));
  const transactions = useAsync(() => api.get<Transaction[]>("/transactions/mine"));

  return (
    <div className="space-y-6">
      <PageTitle
        action={
          <Link to="/bookings/new" className={buttonClass()}>
            New booking
          </Link>
        }
      >
        Welcome, {me?.user.fullName}
      </PageTitle>
      <h2 className="text-lg font-semibold">My bookings</h2>
      <ErrorAlert error={bookings.error} />
      <Table
        headers={["Booking", "Event", "Date and time", "Status", ""]}
        empty={null}
        loading={bookings.loading}
      >
        {bookings.data?.map((booking) => (
          <tr key={booking.BookingID}>
            <Td>
              {bookingTitle(booking)}
              <span className="block text-xs text-snow-500">#{booking.BookingID}</span>
            </Td>
            <Td>{booking.EventType}</Td>
            <Td>
              {formatDate(booking.EventDate)}
              <span className="block text-xs text-snow-500">
                {timeRange(booking.PreferredStartTime, booking.PreferredEndTime)}
              </span>
            </Td>
            <Td>
              <StatusBadge status={booking.BookingStatus} />
            </Td>
            <Td>
              <Link to={`/bookings/${booking.BookingID}`} className="link">
                Open
              </Link>
            </Td>
          </tr>
        ))}
      </Table>
      {bookings.data?.length === 0 && (
        <p className="text-snow-500">
          No bookings yet.{" "}
          <Link to="/services" className="link">
            Browse services
          </Link>
        </p>
      )}
      <h2 className="text-lg font-semibold">My invoices</h2>
      <ErrorAlert error={transactions.error} />
      <Table
        headers={["Invoice", "Booking", "Status", "Total", "Balance", ""]}
        empty="No invoices yet."
        loading={transactions.loading}
      >
        {transactions.data?.map((row) => (
          <tr key={row.InvoiceID}>
            <Td>{row.InvoiceNumber}</Td>
            <Td>#{row.BookingID}</Td>
            <Td>
              <StatusBadge status={row.InvoiceStatus} />
            </Td>
            <Td>{formatMoney(row.TotalAmount)}</Td>
            <Td>{formatMoney(row.BalanceDue)}</Td>
            <Td>
              <Link to={`/invoices/${row.InvoiceID}`} className="link">
                View
              </Link>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
