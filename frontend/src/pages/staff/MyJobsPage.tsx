import { api } from "../../api/client.ts";
import { JobsTable } from "../../components/JobsTable.tsx";
import { ErrorAlert, PageTitle } from "../../components/ui.tsx";
import type { Job } from "../../lib/job-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function MyJobsPage() {
  const jobs = useAsync(() => api.get<Job[]>("/jobs/mine"));
  return (
    <div className="space-y-6">
      <PageTitle>My jobs</PageTitle>
      <ErrorAlert error={jobs.error} />
      <JobsTable jobs={jobs.data} loading={jobs.loading} />
    </div>
  );
}
