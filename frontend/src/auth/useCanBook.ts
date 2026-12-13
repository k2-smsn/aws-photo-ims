import { useAuth } from "./useAuth.ts";

// Booking links show to visitors, who are sent to log in first, and to accounts that may create bookings. Staff
// and admin accounts browse the catalog without them, since the booking form would refuse them.
export function useCanBook(): boolean {
  const { me, can } = useAuth();
  return me === null || can("booking.create.own");
}
