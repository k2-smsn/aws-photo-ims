import { api } from "../../api/client.ts";
import { ErrorAlert, PageTitle, Table, Td } from "../../components/ui.tsx";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";

interface FeedbackRow {
  FeedbackID: number;
  CustomerName: string;
  Rating: number;
  Comment: string | null;
  SubmittedAt: string;
  EmployeeName: string | null;
  ServiceNameSnapshot: string | null;
  EventDate: string;
}

export function FeedbackPage() {
  const feedback = useAsync(() => api.get<FeedbackRow[]>("/feedback"));
  return (
    <div className="space-y-6">
      <PageTitle>Customer feedback</PageTitle>
      <ErrorAlert error={feedback.error} />
      <Table
        headers={["Rating", "Comment", "Customer", "Job", "Photographer", "Sent"]}
        loading={feedback.loading}
      >
        {feedback.data?.map((row) => (
          <tr key={row.FeedbackID}>
            <Td className="whitespace-nowrap">
              <span aria-label={`${row.Rating} of 5`}>
                {"★".repeat(row.Rating) + "☆".repeat(5 - row.Rating)}
              </span>
            </Td>
            <Td className="max-w-md">{row.Comment}</Td>
            <Td>{row.CustomerName}</Td>
            <Td>
              {row.ServiceNameSnapshot ?? "Custom request"}
              <span className="block text-xs text-snow-500">{formatDate(row.EventDate)}</span>
            </Td>
            <Td>{row.EmployeeName ?? ""}</Td>
            <Td>{formatDateTime(row.SubmittedAt)}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
