import type { ReactNode } from "react";
import { Link } from "react-router";
import { timeRange } from "../lib/booking-types.ts";
import { formatDate } from "../lib/format.ts";
import { jobTitle, type Job } from "../lib/job-types.ts";
import { StatusBadge, Table, Td } from "./ui.tsx";

// Jobs with when and where, used by the pool and by "My jobs". `action` adds a button per row.
export function JobsTable({
  jobs,
  loading,
  action,
}: {
  jobs: Job[] | undefined;
  loading: boolean;
  action?: (job: Job) => ReactNode;
}) {
  if (jobs?.length === 0) return <p className="text-snow-500">No jobs here.</p>;
  return (
    <Table headers={["Job", "Date", "Time", "Location", "Status", ""]} loading={loading}>
      {jobs?.map((job) => (
        <tr key={job.TransactionID}>
          <Td>
            <Link to={`/staff/jobs/${job.TransactionID}`} className="link">
              {jobTitle(job)}
            </Link>
            <span className="block text-xs text-snow-500">
              #{job.TransactionID}, {job.EventType}
            </span>
          </Td>
          <Td>{formatDate(job.EventDate)}</Td>
          <Td>{timeRange(job.PreferredStartTime, job.PreferredEndTime)}</Td>
          <Td>{job.EventLocation}</Td>
          <Td>
            <StatusBadge status={job.TransactionStatus} />
            {job.EmployeeName && <span className="block text-xs text-snow-500">{job.EmployeeName}</span>}
          </Td>
          <Td>{action?.(job)}</Td>
        </tr>
      ))}
    </Table>
  );
}
