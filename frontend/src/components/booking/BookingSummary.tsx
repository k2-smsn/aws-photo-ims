import { formatDate, formatMoney } from "../../lib/format.ts";
import { bookingTitle, timeRange, type Booking } from "../../lib/booking-types.ts";
import { Card, StatusBadge } from "../ui.tsx";

export function BookingSummary({
  booking,
  showCustomer = false,
}: {
  booking: Booking;
  showCustomer?: boolean;
}) {
  return (
    <Card>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">{bookingTitle(booking)}</h2>
          <p className="text-sm text-snow-500">Booking #{booking.BookingID}</p>
        </div>
        <StatusBadge status={booking.BookingStatus} />
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {showCustomer && <Item label="Customer" value={booking.CustomerName} />}
        <Item label="Event" value={booking.EventType} />
        <Item label="Date" value={formatDate(booking.EventDate)} />
        <Item label="Time" value={timeRange(booking.PreferredStartTime, booking.PreferredEndTime)} />
        <Item label="Location" value={booking.EventLocation} />
        {booking.ParticipantCount !== null && (
          <Item label="Guests" value={String(booking.ParticipantCount)} />
        )}
        {booking.ServicePriceSnapshot && (
          <Item label="Catalog price" value={formatMoney(booking.ServicePriceSnapshot)} />
        )}
        {booking.QuotedPrice && <Item label="Agreed price" value={formatMoney(booking.QuotedPrice)} />}
      </dl>
      {booking.CustomRequestDescription && (
        <Paragraph label="Request" text={booking.CustomRequestDescription} />
      )}
      {booking.CustomerInstructions && <Paragraph label="Instructions" text={booking.CustomerInstructions} />}
    </Card>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-snow-500">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Paragraph({ label, text }: { label: string; text: string }) {
  return (
    <div className="mt-4 text-sm">
      <p className="text-snow-500">{label}</p>
      <p className="whitespace-pre-line">{text}</p>
    </div>
  );
}
