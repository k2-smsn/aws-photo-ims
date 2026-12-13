export interface Delivery {
  DeliveryID: number;
  TransactionID: number;
  SubmittedByEmail: string;
  DeliveryURL: string | null;
  StorageKey: string | null;
  DeliveryStatus: string;
  IsPaymentOverride: number;
  OverrideReason: string | null;
  SubmittedAt: string;
  ReleasedAt: string | null;
  AcknowledgedAt: string | null;
  BookingID: number;
  TransactionStatus: string;
  EventType: string;
  EventDate: string;
  ServiceNameSnapshot: string | null;
  InvoiceStatus: string;
}

export interface UploadTicket {
  uploadUrl: string;
  storageKey: string;
  maxBytes: number;
}

// The file name shown for an uploaded delivery, without the folder and the random prefix.
export function deliveryLabel(delivery: Delivery): string {
  if (delivery.DeliveryURL) return delivery.DeliveryURL;
  const name = delivery.StorageKey?.slice(delivery.StorageKey.lastIndexOf("/") + 1) ?? "";
  return name.replace(/^[0-9a-f-]{36}-/, "");
}
