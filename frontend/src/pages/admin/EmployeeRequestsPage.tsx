import { useState } from "react";
import { useDialog } from "../../components/dialog-context.ts";
import { api } from "../../api/client.ts";
import { Button, ErrorAlert, PageTitle, Select, StatusBadge, Table, Td } from "../../components/ui.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export interface EmployeeRequestRow {
  EmployeeAccountRequestID: number;
  RequestedByEmail: string;
  FullName: string;
  Email: string;
  PhoneNumber: string | null;
  RequestStatus: string;
  RequestNote: string | null;
  AdminNote: string | null;
  RequestedAt: string;
  ProcessedAt: string | null;
}

export function EmployeeRequestsPage() {
  const [status, setStatus] = useState("PENDING");
  const requests = useAsync(
    () => api.get<EmployeeRequestRow[]>(`/employee-requests${status ? `?status=${status}` : ""}`),
    [status],
  );
  const action = useSubmit();
  const dialog = useDialog();

  async function approve(row: EmployeeRequestRow) {
    const jobTitle = await dialog.prompt({
      title: `Approve ${row.FullName}`,
      label: "Job title (optional)",
      maxLength: 80,
      placeholder: "Photographer",
      confirmLabel: "Approve and send invite",
    });
    if (jobTitle === null) return;
    await action.run(() =>
      api.post(`/employee-requests/${row.EmployeeAccountRequestID}/approve`, { jobTitle }),
    );
    await requests.reload();
  }

  async function reject(row: EmployeeRequestRow) {
    const adminNote = await dialog.prompt({
      title: `Reject ${row.FullName}`,
      label: "Reason for rejecting",
      maxLength: 500,
      multiline: true,
      required: true,
      confirmLabel: "Reject request",
      danger: true,
    });
    if (!adminNote) return;
    await action.run(() =>
      api.post(`/employee-requests/${row.EmployeeAccountRequestID}/reject`, { adminNote }),
    );
    await requests.reload();
  }

  return (
    <div className="space-y-6">
      <PageTitle
        action={
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {["PENDING", "APPROVED", "REJECTED", "CANCELLED"].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        }
      >
        Employee account requests
      </PageTitle>
      <ErrorAlert error={action.error ?? requests.error} />
      <Table
        headers={["Requested", "Name and email", "Requested by", "Note", "Status", "Actions"]}
        empty={null}
        loading={requests.loading}
      >
        {requests.data?.map((row) => (
          <tr key={row.EmployeeAccountRequestID}>
            <Td>{formatDateTime(row.RequestedAt)}</Td>
            <Td>
              {row.FullName}
              <span className="block text-xs text-snow-500">{row.Email}</span>
            </Td>
            <Td>{row.RequestedByEmail}</Td>
            <Td>
              {row.RequestNote}
              {row.AdminNote && <span className="block text-xs text-snow-500">Admin: {row.AdminNote}</span>}
            </Td>
            <Td>
              <StatusBadge status={row.RequestStatus} />
            </Td>
            <Td className="space-x-2 whitespace-nowrap">
              {row.RequestStatus === "PENDING" && (
                <>
                  <Button onClick={() => approve(row)}>Approve</Button>
                  <Button variant="danger" onClick={() => reject(row)}>
                    Reject
                  </Button>
                </>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      {requests.data?.length === 0 && <p className="text-sm text-snow-500">No requests.</p>}
    </div>
  );
}
