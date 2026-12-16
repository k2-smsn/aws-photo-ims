import { Fragment, useState, type FormEvent } from "react";
import { useDialog } from "../../components/dialog-context.ts";
import { Form } from "../../components/form.tsx";
import { api } from "../../api/client.ts";
import {
  Alert,
  Button,
  Card,
  ErrorAlert,
  Field,
  Input,
  PageTitle,
  Select,
  Table,
  Td,
} from "../../components/ui.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

interface AccountRow {
  UserID: number;
  Email: string;
  RoleName: string;
  IsActive: boolean;
  EmailVerifiedAt: string | null;
  LastLoginAt: string | null;
  CustomerName: string | null;
  EmployeeID: number | null;
  EmployeeName: string | null;
  EmployeeActive: boolean | null;
}

export function AccountsPage() {
  const [role, setRole] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ role: "", search: "" });
  const accounts = useAsync(
    () => api.get<AccountRow[]>(`/admin/accounts?${new URLSearchParams(dropEmpty(query))}`),
    [query],
  );
  const action = useSubmit();
  const dialog = useDialog();

  async function toggleAccount(row: AccountRow) {
    const reason = row.IsActive
      ? await dialog.prompt({
          title: `Deactivate ${row.Email}`,
          label: "Reason for deactivating this account",
          maxLength: 500,
          required: true,
          confirmLabel: "Deactivate",
          danger: true,
        })
      : null;
    if (row.IsActive && reason === null) return;
    await action.run(() =>
      api.patch(`/admin/accounts/${row.UserID}/status`, { isActive: !row.IsActive, reason }),
    );
    await accounts.reload();
  }

  async function toggleEmployee(row: AccountRow) {
    const reason = row.EmployeeActive
      ? await dialog.prompt({
          title: "Deactivate employee profile",
          label: "Reason for deactivating this employee profile",
          maxLength: 500,
          required: true,
          confirmLabel: "Deactivate",
          danger: true,
        })
      : null;
    if (row.EmployeeActive && reason === null) return;
    await action.run(() =>
      api.patch(`/admin/employees/${row.EmployeeID}/status`, { isActive: !row.EmployeeActive, reason }),
    );
    await accounts.reload();
  }

  const [profileFor, setProfileFor] = useState<number | null>(null);

  return (
    <div className="space-y-6">
      <PageTitle>Accounts</PageTitle>
      <CreateManagerForm onCreated={accounts.reload} />
      <Form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ role, search });
        }}
      >
        <Field label="Role">
          <Select name="role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All roles</option>
            {["CUSTOMER", "EMPLOYEE", "MANAGER", "ADMIN"].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Search">
          <Input
            name="search"
            maxLength={100}
            placeholder="Email or name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </Form>
      <ErrorAlert error={action.error ?? accounts.error} />
      <Table
        headers={["Email", "Name", "Role", "Status", "Last login", "Actions"]}
        loading={accounts.loading}
      >
        {accounts.data?.map((row) => (
          <Fragment key={row.UserID}>
            <tr>
              <Td>{row.Email}</Td>
              <Td>{row.CustomerName ?? row.EmployeeName ?? ""}</Td>
              <Td>{row.RoleName}</Td>
              <Td>
                {row.IsActive ? "Active" : "Inactive"}
                {!row.EmailVerifiedAt && (
                  <span className="block text-xs text-snow-500">Email not verified</span>
                )}
                {row.EmployeeID && (
                  <span className="block text-xs text-snow-500">
                    Employee profile {row.EmployeeActive ? "active" : "inactive"}
                  </span>
                )}
              </Td>
              <Td>{formatDateTime(row.LastLoginAt)}</Td>
              <Td className="space-x-2 whitespace-nowrap">
                <Button variant={row.IsActive ? "danger" : "secondary"} onClick={() => toggleAccount(row)}>
                  {row.IsActive ? "Deactivate" : "Activate"}
                </Button>
                {row.EmployeeID && (
                  <Button variant="secondary" onClick={() => toggleEmployee(row)}>
                    {row.EmployeeActive ? "Deactivate profile" : "Activate profile"}
                  </Button>
                )}
                {row.RoleName === "MANAGER" && !row.EmployeeID && (
                  <Button
                    variant="secondary"
                    aria-expanded={profileFor === row.UserID}
                    onClick={() => setProfileFor(profileFor === row.UserID ? null : row.UserID)}
                  >
                    Add employee profile
                  </Button>
                )}
              </Td>
            </tr>
            {profileFor === row.UserID && (
              <tr>
                <Td className="bg-snow-50/80" colSpan={6}>
                  <EmployeeProfileForm
                    account={row}
                    onClose={() => setProfileFor(null)}
                    onSaved={async () => {
                      setProfileFor(null);
                      await accounts.reload();
                    }}
                  />
                </Td>
              </tr>
            )}
          </Fragment>
        ))}
      </Table>
    </div>
  );
}

// Gives a manager an employee profile, so they can claim jobs and handle cash tickets.
function EmployeeProfileForm({
  account,
  onClose,
  onSaved,
}: {
  account: AccountRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const { pending, error, run } = useSubmit();

  async function onSubmit() {
    const body = { fullName, jobTitle };
    if (await run(() => api.post(`/admin/accounts/${account.UserID}/employee-profile`, body)))
      await onSaved();
  }

  return (
    <Form className="flex flex-wrap items-end gap-3" error={error} onSubmit={onSubmit}>
      <p className="w-full text-sm font-medium text-snow-700">Employee profile for {account.Email}</p>
      <div className="w-full">
        <ErrorAlert error={error} />
      </div>
      <Field label="Full name">
        <Input
          name="fullName"
          maxLength={150}
          required
          autoFocus
          autoComplete="off"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />
      </Field>
      <Field label="Job title (optional)">
        <Input
          name="jobTitle"
          maxLength={80}
          placeholder="Photographer"
          value={jobTitle}
          onChange={(e) => setJobTitle(e.target.value)}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : "Save profile"}
      </Button>
      <Button type="button" variant="secondary" onClick={onClose}>
        Cancel
      </Button>
    </Form>
  );
}

function CreateManagerForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [withProfile, setWithProfile] = useState(false);
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [created, setCreated] = useState("");
  const { pending, error, run } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const employeeProfile = withProfile ? { fullName, jobTitle } : null;
    if (await run(() => api.post("/admin/managers", { email, employeeProfile }))) {
      setCreated(email);
      setEmail("");
      setFullName("");
      setJobTitle("");
      await onCreated();
    }
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">Create a manager account</h2>
      <Form error={error} className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
        <div className="sm:col-span-2 space-y-2">
          {created && (
            <Alert kind="success">Manager created. A set-password link was emailed to {created}.</Alert>
          )}
          <ErrorAlert error={error} />
        </div>
        <Field label="Email">
          <Input
            name="email"
            maxLength={255}
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={withProfile} onChange={(e) => setWithProfile(e.target.checked)} />
          Also give an employee profile (can claim jobs and take cash)
        </label>
        {withProfile && (
          <>
            <Field label="Full name">
              <Input
                name="fullName"
                maxLength={150}
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </Field>
            <Field label="Job title">
              <Input
                name="jobTitle"
                maxLength={80}
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
            </Field>
          </>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>
            Create manager
          </Button>
        </div>
      </Form>
    </Card>
  );
}

function dropEmpty(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value));
}
