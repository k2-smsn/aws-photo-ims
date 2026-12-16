import { PHONE_FIELD } from "../../lib/field-rules.ts";
import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { useDialog } from "../../components/dialog-context.ts";
import { api } from "../../api/client.ts";
import {
  Alert,
  Button,
  Card,
  ErrorAlert,
  Field,
  Input,
  PageTitle,
  StatusBadge,
  Table,
  Td,
  TextArea,
} from "../../components/ui.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";
import type { EmployeeRequestRow } from "../admin/EmployeeRequestsPage.tsx";

const EMPTY = { fullName: "", email: "", phoneNumber: "", requestNote: "" };

export function RequestEmployeePage() {
  const [form, setForm] = useState(EMPTY);
  const [sent, setSent] = useState(false);
  const mine = useAsync(() => api.get<EmployeeRequestRow[]>("/employee-requests/mine"));
  const submit = useSubmit();
  const cancel = useSubmit();
  const dialog = useDialog();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSent(false);
    if (await submit.run(() => api.post("/employee-requests", form))) {
      setSent(true);
      setForm(EMPTY);
      await mine.reload();
    }
  }

  async function onCancel(requestId: number) {
    const confirmed = await dialog.confirm({
      title: "Cancel this request?",
      message: "The admin will no longer see it.",
      confirmLabel: "Cancel request",
      danger: true,
    });
    if (!confirmed) return;
    await cancel.run(() => api.post(`/employee-requests/${requestId}/cancel`));
    await mine.reload();
  }

  return (
    <div className="space-y-6">
      <PageTitle>Request an employee account</PageTitle>
      <Card>
        <Form error={submit.error} className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
          <div className="space-y-2 sm:col-span-2">
            {sent && <Alert kind="success">Request sent to the administrator.</Alert>}
            <ErrorAlert error={submit.error} />
          </div>
          <Field label="Full name">
            <Input
              name="fullName"
              maxLength={150}
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            />
          </Field>
          <Field label="Email">
            <Input
              name="email"
              maxLength={255}
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </Field>
          <Field label="Phone number">
            <Input
              name="phoneNumber"
              {...PHONE_FIELD}
              value={form.phoneNumber}
              onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
            />
          </Field>
          <Field label="Note for the administrator">
            <TextArea
              name="requestNote"
              maxLength={500}
              value={form.requestNote}
              onChange={(e) => setForm({ ...form, requestNote: e.target.value })}
            />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={submit.pending}>
              Send request
            </Button>
          </div>
        </Form>
      </Card>
      <h2 className="text-lg font-semibold">My requests</h2>
      <ErrorAlert error={cancel.error ?? mine.error} />
      <Table headers={["Requested", "Name and email", "Status", "Admin note", ""]} loading={mine.loading}>
        {mine.data?.map((row) => (
          <tr key={row.EmployeeAccountRequestID}>
            <Td>{formatDateTime(row.RequestedAt)}</Td>
            <Td>
              {row.FullName}
              <span className="block text-xs text-snow-500">{row.Email}</span>
            </Td>
            <Td>
              <StatusBadge status={row.RequestStatus} />
            </Td>
            <Td>{row.AdminNote}</Td>
            <Td>
              {row.RequestStatus === "PENDING" && (
                <Button variant="secondary" onClick={() => onCancel(row.EmployeeAccountRequestID)}>
                  Cancel
                </Button>
              )}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
