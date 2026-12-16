import { useState } from "react";
import { Form } from "../../components/form.tsx";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import {
  Button,
  ErrorAlert,
  Input,
  PageTitle,
  Select,
  StatusBadge,
  Table,
  Td,
} from "../../components/ui.tsx";
import { bookingTitle, timeRange, type Booking } from "../../lib/booking-types.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";

export const BOOKING_STATUSES = [
  "PENDING_REVIEW",
  "SCHEDULE_PROPOSED",
  "AWAITING_QUOTATION",
  "QUOTATION_SENT",
  "AWAITING_DEPOSIT",
  "CONFIRMED",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
  "EXPIRED",
];

export function BookingQueuePage() {
  const [status, setStatus] = useState("PENDING_REVIEW");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ status: "PENDING_REVIEW", search: "" });
  const bookings = useAsync(() => {
    const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value));
    return api.get<Booking[]>(`/bookings?${params}`);
  }, [query]);

  return (
    <div className="space-y-6">
      <PageTitle>Bookings</PageTitle>
      <Form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ status, search });
        }}
      >
        <Select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {BOOKING_STATUSES.map((name) => (
            <option key={name} value={name}>
              {name.replaceAll("_", " ")}
            </option>
          ))}
        </Select>
        <Input
          name="search"
          maxLength={100}
          placeholder="Customer, event or service"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </Form>
      <ErrorAlert error={bookings.error} />
      <Table
        headers={["Booking", "Customer", "Event date", "Requested", "Status", ""]}
        empty={null}
        loading={bookings.loading}
      >
        {bookings.data?.map((booking) => (
          <tr key={booking.BookingID}>
            <Td>
              {bookingTitle(booking)}
              <span className="block text-xs text-snow-500">
                #{booking.BookingID}, {booking.EventType}
              </span>
            </Td>
            <Td>{booking.CustomerName}</Td>
            <Td>
              {formatDate(booking.EventDate)}
              <span className="block text-xs text-snow-500">
                {timeRange(booking.PreferredStartTime, booking.PreferredEndTime)}
              </span>
            </Td>
            <Td>{formatDateTime(booking.CreatedAt)}</Td>
            <Td>
              <StatusBadge status={booking.BookingStatus} />
            </Td>
            <Td>
              <Link to={`/staff/bookings/${booking.BookingID}`} className="link">
                Open
              </Link>
            </Td>
          </tr>
        ))}
      </Table>
      {bookings.data?.length === 0 && <p className="text-sm text-snow-500">No bookings match.</p>}
    </div>
  );
}
