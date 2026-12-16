import { useState } from "react";
import { Form } from "../../components/form.tsx";
import { api } from "../../api/client.ts";
import { Button, ErrorAlert, Field, Input, PageTitle, Table, Td } from "../../components/ui.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";

interface AuditRow {
  LogID: number;
  Email: string | null;
  EntityName: string;
  RecordID: number | null;
  ActionType: string;
  OldValues: unknown;
  NewValues: unknown;
  Reason: string | null;
  CreatedAt: string;
}

interface AuditPage {
  rows: AuditRow[];
  total: number;
  page: number;
  pageSize: number;
  entities: string[] | null;
}

const EMPTY = { entity: "", action: "", email: "", from: "", to: "" };

// The audit trail with filters. Managers see business records; administrators see every record.
export function AuditLogPage() {
  const [form, setForm] = useState(EMPTY);
  const [filter, setFilter] = useState({ ...EMPTY, page: 1 });
  const query = new URLSearchParams(
    Object.entries(filter)
      .filter(([, value]) => value !== "")
      .map(([key, value]) => [key, String(value)]),
  ).toString();
  const audit = useAsync(() => api.get<AuditPage>(`/audit-logs?${query}`), [query]);
  const pages = audit.data ? Math.max(1, Math.ceil(audit.data.total / audit.data.pageSize)) : 1;
  const set = (key: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: key === "email" ? event.target.value : event.target.value.toUpperCase() });

  return (
    <div className="space-y-6">
      <PageTitle>Audit log</PageTitle>
      <Form
        className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter({ ...form, from: form.from.toLowerCase(), to: form.to.toLowerCase(), page: 1 });
        }}
      >
        <Field label="Table">
          <Input
            list="audit-entities"
            maxLength={30}
            value={form.entity}
            onChange={set("entity")}
            placeholder="BOOKINGS"
          />
        </Field>
        <Field label="Action">
          <Input maxLength={40} value={form.action} onChange={set("action")} placeholder="APPROVE" />
        </Field>
        <Field label="User email">
          <Input maxLength={254} value={form.email} onChange={set("email")} />
        </Field>
        <Field label="From">
          <Input
            name="from"
            type="date"
            value={form.from}
            onChange={(e) => setForm({ ...form, from: e.target.value })}
          />
        </Field>
        <Field label="To">
          <Input
            name="to"
            type="date"
            value={form.to}
            onChange={(e) => setForm({ ...form, to: e.target.value })}
          />
        </Field>
        <div className="flex items-end">
          <Button type="submit" variant="secondary">
            Filter
          </Button>
        </div>
        <datalist id="audit-entities">
          {audit.data?.entities?.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </Form>
      <ErrorAlert error={audit.error} />
      {audit.data && <p className="text-sm text-snow-500">{audit.data.total} records</p>}
      <Table headers={["When", "Who", "Record", "Action", "Details"]} loading={audit.loading}>
        {audit.data?.rows.map((row) => (
          <tr key={row.LogID}>
            <Td className="whitespace-nowrap">{formatDateTime(row.CreatedAt)}</Td>
            <Td>{row.Email ?? "System"}</Td>
            <Td>
              {row.EntityName}
              {row.RecordID !== null && ` #${row.RecordID}`}
            </Td>
            <Td>{row.ActionType}</Td>
            <Td className="max-w-md text-xs">
              {row.Reason && <p>Reason: {row.Reason}</p>}
              {(row.OldValues !== null || row.NewValues !== null) && (
                <details>
                  <summary className="cursor-pointer text-glacier-700">Values</summary>
                  <pre className="whitespace-pre-wrap break-all">
                    {JSON.stringify({ before: row.OldValues, after: row.NewValues }, null, 2)}
                  </pre>
                </details>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      <div className="flex items-center gap-3 text-sm">
        <Button
          variant="secondary"
          disabled={filter.page <= 1}
          onClick={() => setFilter({ ...filter, page: filter.page - 1 })}
        >
          Previous
        </Button>
        <span>
          Page {filter.page} of {pages}
        </span>
        <Button
          variant="secondary"
          disabled={filter.page >= pages}
          onClick={() => setFilter({ ...filter, page: filter.page + 1 })}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
