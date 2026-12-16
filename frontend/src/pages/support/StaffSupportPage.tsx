import { useState } from "react";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { SupportTable } from "../../components/SupportTable.tsx";
import { ErrorAlert, PageTitle, Select } from "../../components/ui.tsx";
import type { SupportTicket } from "../../lib/support-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

// Managers see every ticket; employees see the tickets assigned to them.
export function StaffSupportPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState("");
  const path = can("support.manage") ? "/support-tickets" : "/support-tickets/assigned";
  const tickets = useAsync(
    () => api.get<SupportTicket[]>(`${path}${status ? `?status=${status}` : ""}`),
    [path, status],
  );

  return (
    <div className="space-y-6">
      <PageTitle>Support tickets</PageTitle>
      <Select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"].map((name) => (
          <option key={name} value={name}>
            {name.replace("_", " ")}
          </option>
        ))}
      </Select>
      <ErrorAlert error={tickets.error} />
      <SupportTable tickets={tickets.data} loading={tickets.loading} showCustomer />
    </div>
  );
}
