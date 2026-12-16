import { useState } from "react";
import { api } from "../../api/client.ts";
import { Alert, Button, ErrorAlert, Input, PageTitle, Table, Td } from "../../components/ui.tsx";
import { formatDateTime } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

interface SettingRow {
  ConfigKey: string;
  ConfigValue: string;
  Description: string | null;
  UpdatedAt: string;
}

export function SettingsPage() {
  const settings = useAsync(() => api.get<SettingRow[]>("/admin/settings"));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState("");
  const action = useSubmit();

  async function save(key: string) {
    setSaved("");
    const value = drafts[key];
    if (value === undefined) return;
    if (await action.run(() => api.put(`/admin/settings/${key}`, { value }))) {
      setSaved(key);
      setDrafts(({ [key]: _, ...rest }) => rest);
      await settings.reload();
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle>System settings</PageTitle>
      {saved && <Alert kind="success">{saved} saved.</Alert>}
      <ErrorAlert error={action.error ?? settings.error} />
      <Table headers={["Setting", "Value", "Last changed", ""]} loading={settings.loading}>
        {settings.data?.map((row) => (
          <tr key={row.ConfigKey}>
            <Td>
              <code>{row.ConfigKey}</code>
              <span className="block text-xs text-snow-500">{row.Description}</span>
            </Td>
            <Td>
              <Input
                maxLength={1000}
                value={drafts[row.ConfigKey] ?? row.ConfigValue}
                onChange={(e) => setDrafts({ ...drafts, [row.ConfigKey]: e.target.value })}
              />
            </Td>
            <Td>{formatDateTime(row.UpdatedAt)}</Td>
            <Td>
              <Button
                variant="secondary"
                disabled={drafts[row.ConfigKey] === undefined}
                onClick={() => save(row.ConfigKey)}
              >
                Save
              </Button>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
