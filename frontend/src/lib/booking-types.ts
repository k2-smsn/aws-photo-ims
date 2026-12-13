import type { Transaction } from "./transaction-types.ts";

export interface Booking {
  BookingID: number;
  CustomerID: number;
  CustomerName: string;
  ServiceID: number | null;
  BookingType: "CATALOG" | "CUSTOM";
  CustomRequestDescription: string | null;
  EventType: string;
  EventDate: string;
  PreferredStartTime: string;
  PreferredEndTime: string;
  EventLocation: string;
  ParticipantCount: number | null;
  CustomerInstructions: string | null;
  ServiceNameSnapshot: string | null;
  ServiceDescriptionSnapshot: string | null;
  ServicePriceSnapshot: string | null;
  QuotedPrice: string | null;
  BookingStatus: string;
  PaymentDeadline: string | null;
  CreatedAt: string;
}

export interface StatusHistory {
  BookingStatusHistoryID: number;
  ChangedByEmail: string | null;
  PreviousStatus: string | null;
  NewStatus: string;
  Reason: string | null;
  ChangedAt: string;
}

export interface Proposal {
  ScheduleHistoryID: number;
  PreviousEventDate: string;
  PreviousStartTime: string;
  PreviousEndTime: string;
  ProposedEventDate: string;
  ProposedStartTime: string;
  ProposedEndTime: string;
  ProposalStatus: string;
  ResponseAt: string | null;
  CreatedAt: string;
}

export interface QuotationItem {
  QuotationItemID: number;
  ItemDescription: string;
  Quantity: number;
  UnitPrice: string;
  Subtotal: string;
}

export interface Quotation {
  QuotationID: number;
  QuotationNumber: string;
  VersionNumber: number;
  TotalAmount: string;
  QuotationStatus: string;
  ValidUntil: string | null;
  CustomerResponseAt: string | null;
  CreatedAt: string;
  items: QuotationItem[];
}

export interface BookingDetail {
  transaction: Transaction | null;
  feedback: { Rating: number; Comment: string | null; SubmittedAt: string } | null;
  booking: Booking;
  statusHistory: StatusHistory[];
  proposals: Proposal[];
  quotations: Quotation[];
}

export function bookingTitle(booking: Booking): string {
  return booking.ServiceNameSnapshot ?? "Custom request";
}

export function timeRange(start: string, end: string): string {
  return `${start.slice(0, 5)} to ${end.slice(0, 5)}`;
}
