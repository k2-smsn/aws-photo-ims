import { formatDateTime } from "../../lib/format.ts";
import type { StatusHistory } from "../../lib/booking-types.ts";
import { Card } from "../ui.tsx";

export function StatusTimeline({ history }: { history: StatusHistory[] }) {
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">Timeline</h2>
      <ol className="space-y-3 border-l border-snow-200 pl-4 text-sm">
        {history.map((row) => (
          <li key={row.BookingStatusHistoryID}>
            <p className="font-medium">{row.NewStatus.replaceAll("_", " ")}</p>
            <p className="text-snow-500">
              {formatDateTime(row.ChangedAt)}
              {row.ChangedByEmail ? ` by ${row.ChangedByEmail}` : " by the system"}
            </p>
            {row.Reason && <p className="text-snow-700">{row.Reason}</p>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
