// The occasions offered in the booking form. The API accepts only these, from its own copy in
// `backend/src/modules/bookings/event-types.ts`.
export const EVENT_TYPES = [
  "Wedding",
  "Prenup",
  "Debut",
  "Birthday",
  "Christening",
  "Graduation",
  "Family event",
  "Corporate event",
  "Product shoot",
  "Store opening",
  "Other",
] as const;
