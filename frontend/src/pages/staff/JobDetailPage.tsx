import { useState } from "react";
import { useDialog } from "../../components/dialog-context.ts";
import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { DeliveryPanel } from "../../components/DeliveryPanel.tsx";
import {
  Alert,
  Button,
  Card,
  ErrorAlert,
  Field,
  Input,
  PageTitle,
  Select,
  StatusBadge,
} from "../../components/ui.tsx";
import { timeRange } from "../../lib/booking-types.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { jobTitle, NEXT_STEP, type EmployeeOption, type JobDetail } from "../../lib/job-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export function JobDetailPage() {
  const { id } = useParams();
  const { me, can } = useAuth();
  const detail = useAsync(() => api.get<JobDetail>(`/jobs/${id}`), [id]);
  const action = useSubmit();
  const dialog = useDialog();
  const [message, setMessage] = useState("");

  async function run(request: () => Promise<unknown>, done: string) {
    if (await action.run(request)) {
      setMessage(done);
      await detail.reload();
    }
  }

  if (detail.error) return <ErrorAlert error={detail.error} />;
  if (!detail.data) return <p className="text-snow-500">Loading...</p>;
  const { job, contact, claimHistory, statusHistory } = detail.data;
  const mine = Boolean(me?.employee?.IsActive) && job.EmployeeID === me?.employee?.EmployeeID;
  const next = mine ? NEXT_STEP[job.TransactionStatus] : undefined;
  const showDeliveries =
    DELIVERY_STATUSES.includes(job.TransactionStatus) &&
    (mine || can("delivery.review") || can("job.intervene"));

  async function release() {
    const reason = await dialog.prompt({
      title: "Release this job",
      label: "Why are you releasing this job?",
      maxLength: 500,
      hint: "The job goes back to the pool for another employee.",
      multiline: true,
      required: true,
      confirmLabel: "Release job",
      danger: true,
    });
    if (reason)
      void run(() => api.post(`/jobs/${job.TransactionID}/release`, { reason }), "Job released to the pool.");
  }

  return (
    <div className="space-y-6">
      <Link to={mine ? "/staff/jobs/mine" : "/staff/jobs"} className="text-sm link">
        {mine ? "My jobs" : "Job pool"}
      </Link>
      <PageTitle>Job #{job.TransactionID}</PageTitle>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={action.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="space-y-3">
            <div className="flex items-start justify-between gap-4">
              <h2 className="text-lg font-semibold">{jobTitle(job)}</h2>
              <StatusBadge status={job.TransactionStatus} />
            </div>
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <Row label="Event" value={job.EventType} />
              <Row label="Date" value={formatDate(job.EventDate)} />
              <Row label="Time" value={timeRange(job.PreferredStartTime, job.PreferredEndTime)} />
              <Row label="Location" value={job.EventLocation} />
              <Row label="Guests" value={job.ParticipantCount?.toString() ?? "Not given"} />
              <Row label="Assigned to" value={job.EmployeeName ?? "Nobody yet"} />
              {job.WorkStartedAt && <Row label="Work started" value={formatDateTime(job.WorkStartedAt)} />}
            </dl>
            {job.CustomRequestDescription && (
              <p className="text-sm">Request: {job.CustomRequestDescription}</p>
            )}
            {job.CustomerInstructions && <p className="text-sm">Instructions: {job.CustomerInstructions}</p>}
            {contact && (
              <p className="text-sm">
                Customer: {contact.CustomerName}, {contact.Email}
                {contact.PhoneNumber && `, ${contact.PhoneNumber}`}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {job.TransactionStatus === "AVAILABLE" && can("job.claim") && (
                <Button
                  disabled={action.pending}
                  onClick={() => run(() => api.post(`/jobs/${job.TransactionID}/claim`), "Job claimed.")}
                >
                  Claim
                </Button>
              )}
              {next && (
                <Button
                  disabled={action.pending}
                  onClick={() =>
                    run(
                      () => api.post(`/jobs/${job.TransactionID}/status`, { status: next.status }),
                      "Status updated.",
                    )
                  }
                >
                  {next.label}
                </Button>
              )}
              {mine && job.TransactionStatus === "CLAIMED" && (
                <Button variant="secondary" disabled={action.pending} onClick={release}>
                  Release job
                </Button>
              )}
            </div>
            {mine && job.TransactionStatus === "POST_PROCESSING" && (
              <p className="text-sm text-snow-600">
                When the photos are ready, submit the delivery to finish this job.
              </p>
            )}
          </Card>
          {showDeliveries && (
            <DeliveryPanel
              jobId={job.TransactionID}
              canSubmit={mine && ["POST_PROCESSING", "READY_FOR_DELIVERY"].includes(job.TransactionStatus)}
              onChange={detail.reload}
            />
          )}
          {can("job.intervene") && (
            <ManagerPanel jobId={job.TransactionID} status={job.TransactionStatus} onDone={run} />
          )}
        </div>
        <div className="space-y-6">
          {claimHistory.length > 0 && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold">Assignment history</h2>
              <ol className="space-y-3 text-sm">
                {claimHistory.map((row) => (
                  <li key={row.ClaimID}>
                    <p className="font-medium">
                      {row.ActionType.replaceAll("_", " ").toLowerCase()}: {row.EmployeeName}
                    </p>
                    <p className="text-snow-500">
                      {formatDateTime(row.ActionAt)} by {row.ActionByEmail}
                    </p>
                    {row.Reason && <p>{row.Reason}</p>}
                  </li>
                ))}
              </ol>
            </Card>
          )}
          {statusHistory.length > 0 && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold">Job history</h2>
              <ol className="space-y-3 text-sm">
                {statusHistory.map((row) => (
                  <li key={row.StatusHistoryID}>
                    <p className="font-medium">{row.NewStatus.replaceAll("_", " ")}</p>
                    <p className="text-snow-500">{formatDateTime(row.UpdatedAt)}</p>
                    {row.Reason && <p>{row.Reason}</p>}
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

const DELIVERY_STATUSES = ["POST_PROCESSING", "READY_FOR_DELIVERY", "COMPLETED"];
const ASSIGNABLE = ["AVAILABLE", "CLAIMED", "IN_PROGRESS", "POST_PROCESSING", "READY_FOR_DELIVERY"];
const REMOVABLE = ["CLAIMED", "IN_PROGRESS", "POST_PROCESSING"];

function ManagerPanel({
  jobId,
  status,
  onDone,
}: {
  jobId: number;
  status: string;
  onDone: (request: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const employees = useAsync(() => api.get<EmployeeOption[]>("/jobs/employees"));
  const [employeeId, setEmployeeId] = useState("");
  const [reason, setReason] = useState("");
  if (!ASSIGNABLE.includes(status)) return null;

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Manager actions</h2>
      <ErrorAlert error={employees.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Employee">
          <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">Choose an employee</option>
            {employees.data?.map((employee) => (
              <option key={employee.EmployeeID} value={employee.EmployeeID}>
                {employee.FullName} ({employee.Email})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reason">
          <Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!employeeId || !reason}
          onClick={() =>
            onDone(
              () => api.post(`/jobs/${jobId}/assign`, { employeeId: Number(employeeId), reason }),
              "Employee assigned.",
            )
          }
        >
          Assign
        </Button>
        {REMOVABLE.includes(status) && (
          <Button
            variant="danger"
            disabled={!reason}
            onClick={() =>
              onDone(
                () => api.post(`/jobs/${jobId}/remove`, { reason }),
                "Employee removed; the job is back in the pool.",
              )
            }
          >
            Remove current employee
          </Button>
        )}
      </div>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-snow-500">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
