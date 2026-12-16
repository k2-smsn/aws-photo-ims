import { useState } from "react";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { JobsTable } from "../../components/JobsTable.tsx";
import { Alert, Button, ErrorAlert, PageTitle } from "../../components/ui.tsx";
import type { Job } from "../../lib/job-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export function JobPoolPage() {
  const { can } = useAuth();
  const jobs = useAsync(() => api.get<Job[]>("/jobs/pool"));
  const action = useSubmit();
  const [message, setMessage] = useState("");

  async function claim(job: Job) {
    if (await action.run(() => api.post(`/jobs/${job.TransactionID}/claim`))) {
      setMessage(`You claimed job #${job.TransactionID}. It is now in "My jobs".`);
      await jobs.reload();
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle>Job pool</PageTitle>
      <p className="text-sm text-snow-600">
        Confirmed bookings waiting for a photographer. A job that overlaps one you already hold cannot be
        claimed.
      </p>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={jobs.error ?? action.error} />
      <JobsTable
        jobs={jobs.data}
        loading={jobs.loading}
        action={(job) =>
          can("job.claim") && (
            <Button disabled={action.pending} onClick={() => claim(job)}>
              Claim
            </Button>
          )
        }
      />
    </div>
  );
}
