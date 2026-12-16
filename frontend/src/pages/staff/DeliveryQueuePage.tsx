import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import { ErrorAlert, PageTitle, Select, StatusBadge, Table, Td } from "../../components/ui.tsx";
import { deliveryLabel, type Delivery } from "../../lib/delivery-types.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";

const STATUSES = ["SUBMITTED", "REVISION_REQUESTED", "RELEASED", "ACKNOWLEDGED", "REPLACED"];

// Deliveries waiting for a manager. Reviewing happens on the job page, which shows the full submission history.
export function DeliveryQueuePage() {
  const [status, setStatus] = useState("SUBMITTED");
  const deliveries = useAsync(
    () => api.get<Delivery[]>(`/deliveries${status ? `?status=${status}` : ""}`),
    [status],
  );

  return (
    <div className="space-y-6">
      <PageTitle>Deliveries</PageTitle>
      <ErrorAlert error={deliveries.error} />
      <Select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {STATUSES.map((name) => (
          <option key={name} value={name}>
            {name.replaceAll("_", " ")}
          </option>
        ))}
      </Select>
      <Table headers={["Job", "Event", "Submission", "Invoice", "Status", ""]} loading={deliveries.loading}>
        {deliveries.data?.map((delivery) => (
          <tr key={delivery.DeliveryID}>
            <Td>
              {delivery.ServiceNameSnapshot ?? "Custom request"}
              <span className="block text-xs text-snow-500">#{delivery.TransactionID}</span>
            </Td>
            <Td>
              {delivery.EventType}, {formatDate(delivery.EventDate)}
            </Td>
            <Td className="max-w-xs break-all">
              {deliveryLabel(delivery)}
              <span className="block text-xs text-snow-500">{formatDateTime(delivery.SubmittedAt)}</span>
            </Td>
            <Td>{delivery.InvoiceStatus.replaceAll("_", " ")}</Td>
            <Td>
              <StatusBadge status={delivery.DeliveryStatus} />
            </Td>
            <Td>
              <Link to={`/staff/jobs/${delivery.TransactionID}`} className="link">
                Review
              </Link>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
