import { api } from "../api/client.ts";

// Asks the API for a fresh download link each time, then opens it: files download in place, external links open
// in a new tab.
export async function openDelivery(deliveryId: number): Promise<void> {
  const link = await api.get<{ url: string; external: boolean }>(`/deliveries/${deliveryId}/download`);
  if (link.external) window.open(link.url, "_blank", "noopener");
  else window.location.assign(link.url);
}
