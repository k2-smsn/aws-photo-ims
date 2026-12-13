import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import {
  Button,
  ErrorAlert,
  Input,
  PageTitle,
  Select,
  StatusBadge,
  Table,
  Td,
} from "../../components/ui.tsx";
import { formatDate, formatMoney } from "../../lib/format.ts";
import type { Transaction } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export const TRANSACTION_STATUSES = [
  "AWAITING_DEPOSIT",
  "AVAILABLE",
  "CLAIMED",
  "IN_PROGRESS",
  "POST_PROCESSING",
  "READY_FOR_DELIVERY",
  "COMPLETED",
  "CANCELLED",
];

export function TransactionsPage() {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ status: "", search: "" });
  const transactions = useAsync(() => {
    const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value));
    return api.get<Transaction[]>(`/transactions?${params}`);
  }, [query]);

  return (
    <div className="space-y-6">
      <PageTitle>Transactions</PageTitle>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ status, search });
        }}
      >
        <Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {TRANSACTION_STATUSES.map((name) => (
            <option key={name} value={name}>
              {name.replaceAll("_", " ")}
            </option>
          ))}
        </Select>
        <Input
          placeholder="Customer, invoice or service"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>
      <ErrorAlert error={transactions.error} />
      <Table headers={["Job", "Customer", "Event date", "Assigned to", "Status", "Invoice", "Balance", ""]}>
        {transactions.data?.map((row) => (
          <tr key={row.TransactionID}>
            <Td>
              {row.ServiceNameSnapshot ?? "Custom request"}
              <span className="block text-xs text-gray-500">#{row.TransactionID}</span>
            </Td>
            <Td>{row.CustomerName}</Td>
            <Td>{formatDate(row.EventDate)}</Td>
            <Td>{row.EmployeeName ?? "Unassigned"}</Td>
            <Td>
              <StatusBadge status={row.TransactionStatus} />
            </Td>
            <Td>
              {row.InvoiceNumber}
              <span className="block text-xs text-gray-500">{row.InvoiceStatus.replaceAll("_", " ")}</span>
            </Td>
            <Td>{formatMoney(row.BalanceDue)}</Td>
            <Td>
              <Link to={`/staff/transactions/${row.TransactionID}`} className="text-blue-700 underline">
                Open
              </Link>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
