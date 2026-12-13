import { api } from "../api/client.ts";
import { deliveryLabel, type Delivery } from "../lib/delivery-types.ts";
import { openDelivery } from "../lib/download.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAsync } from "../lib/useAsync.ts";
import { useSubmit } from "../lib/useSubmit.ts";
import { Button, Card, ErrorAlert, StatusBadge } from "./ui.tsx";

// Released photos of one booking, with a download that fetches a fresh link each time and a "received" button.
export function CustomerDeliveries({ bookingId }: { bookingId: number }) {
  const deliveries = useAsync(() => api.get<Delivery[]>("/deliveries/mine"));
  const action = useSubmit();
  const mine = deliveries.data?.filter((delivery) => delivery.BookingID === bookingId) ?? [];
  if (mine.length === 0) return null;

  async function acknowledge(deliveryId: number) {
    if (await action.run(() => api.post(`/deliveries/${deliveryId}/acknowledge`))) await deliveries.reload();
  }

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Your photos</h2>
      <ErrorAlert error={deliveries.error ?? action.error} />
      {mine.map((delivery) => (
        <div key={delivery.DeliveryID} className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="break-all">
            {deliveryLabel(delivery)}
            <span className="block text-xs text-gray-500">
              Released {formatDateTime(delivery.ReleasedAt)}
            </span>
          </span>
          <span className="flex items-center gap-2">
            <StatusBadge status={delivery.DeliveryStatus} />
            <Button onClick={() => action.run(() => openDelivery(delivery.DeliveryID))}>
              {delivery.DeliveryURL ? "Open link" : "Download"}
            </Button>
            {delivery.DeliveryStatus === "RELEASED" && (
              <Button
                variant="secondary"
                disabled={action.pending}
                onClick={() => acknowledge(delivery.DeliveryID)}
              >
                I received them
              </Button>
            )}
          </span>
        </div>
      ))}
    </Card>
  );
}
