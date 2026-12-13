// EVENT TYPES
// The occasions a customer can pick when booking. The booking form shows the same list from
// `frontend/src/lib/event-types.ts`; this copy is the one the API enforces.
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
