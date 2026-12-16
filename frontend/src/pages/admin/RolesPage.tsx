import { useState } from "react";
import { useDialog } from "../../components/dialog-context.ts";
import { api } from "../../api/client.ts";
import { Button, Card, ErrorAlert, Loading, PageTitle, Select } from "../../components/ui.tsx";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

interface RolesResponse {
  roles: {
    RoleID: number;
    RoleName: string;
    Description: string | null;
    permissions: { code: string; description: string | null }[];
  }[];
  catalog: Record<string, string>;
}

export function RolesPage() {
  const roles = useAsync(() => api.get<RolesResponse>("/admin/roles"));
  const action = useSubmit();
  const dialog = useDialog();
  const [selected, setSelected] = useState<Record<number, string>>({});

  async function grant(roleId: number) {
    const code = selected[roleId];
    if (!code) return;
    await action.run(() => api.post(`/admin/roles/${roleId}/permissions`, { code }));
    await roles.reload();
  }

  async function revoke(roleId: number, code: string) {
    const confirmed = await dialog.confirm({
      title: `Remove ${code}?`,
      message: "Accounts with this role lose the permission at once.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!confirmed) return;
    await action.run(() => api.delete(`/admin/roles/${roleId}/permissions/${encodeURIComponent(code)}`));
    await roles.reload();
  }

  return (
    <div className="space-y-6">
      <PageTitle>Roles and permissions</PageTitle>
      <ErrorAlert error={action.error ?? roles.error} />
      {!roles.data && roles.loading && <Loading />}
      <div className="grid gap-4 md:grid-cols-2">
        {roles.data?.roles.map((role) => {
          const missing = Object.keys(roles.data!.catalog).filter(
            (code) => !role.permissions.some((p) => p.code === code),
          );
          return (
            <Card key={role.RoleID}>
              <h2 className="text-lg font-semibold">{role.RoleName}</h2>
              <p className="mb-3 text-sm text-snow-500">{role.Description}</p>
              <ul className="mb-4 space-y-1 text-sm">
                {role.permissions.map((permission) => (
                  <li key={permission.code} className="flex items-center justify-between gap-2">
                    <span>
                      <code>{permission.code}</code>
                      <span className="block text-xs text-snow-500">{permission.description}</span>
                    </span>
                    <button
                      className="text-xs text-red-700 underline"
                      onClick={() => revoke(role.RoleID, permission.code)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Select
                  value={selected[role.RoleID] ?? ""}
                  onChange={(e) => setSelected({ ...selected, [role.RoleID]: e.target.value })}
                >
                  <option value="">Add a permission...</option>
                  {missing.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </Select>
                <Button variant="secondary" onClick={() => grant(role.RoleID)}>
                  Add
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
