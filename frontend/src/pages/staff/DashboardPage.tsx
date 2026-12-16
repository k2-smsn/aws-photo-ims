import { useState } from "react";
import { Form } from "../../components/form.tsx";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
import { RevenueBars } from "../../components/RevenueBars.tsx";
import {
  Button,
  Card,
  ErrorAlert,
  Field,
  Input,
  Loading,
  PageTitle,
  StatusBadge,
  Table,
  Td,
} from "../../components/ui.tsx";
import { formatDate, formatMoney } from "../../lib/format.ts";
import type { Dashboard } from "../../lib/report-types.ts";
import { useAsync } from "../../lib/useAsync.ts";

export function DashboardPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const query = new URLSearchParams(Object.entries(range).filter(([, value]) => value)).toString();
  const dashboard = useAsync(() => api.get<Dashboard>(`/reports/dashboard?${query}`), [query]);
  const data = dashboard.data;

  return (
    <div className="space-y-6">
      <PageTitle>Dashboard</PageTitle>
      <Form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setRange({ from, to });
        }}
      >
        <Field label="From">
          <Input name="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <Input name="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
        <a className="text-sm link" href={`/api/reports/revenue.csv?${query}`}>
          Revenue CSV
        </a>
        <a className="text-sm link" href={`/api/reports/bookings.csv?${query}`}>
          Bookings CSV
        </a>
      </Form>
      <ErrorAlert error={dashboard.error} />
      {!data && dashboard.loading && <Loading />}
      {data && (
        <>
          <p className="text-sm text-snow-500">
            Showing {formatDate(data.range.from)} to {formatDate(data.range.to)}. Pool, balances, shoots and
            workload are as of now.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Net revenue" value={formatMoney(data.revenueTotal)} />
            <Tile label="Unpaid balances" value={formatMoney(data.unpaid.total)} />
            <Tile label="Jobs in the pool" value={String(data.jobsInPool)} />
            <Tile
              label="Average rating"
              value={data.rating.average ? `${data.rating.average} / 5` : "None yet"}
              note={`${data.rating.count} ratings`}
            />
          </div>
          <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
            <Card className="space-y-3">
              <h2 className="text-lg font-semibold">Net revenue by month</h2>
              <RevenueBars months={data.revenueByMonth} />
              <Table headers={["Month", "Payments", "Refunds", "Net"]}>
                {data.revenueByMonth.map((month) => (
                  <tr key={month.month}>
                    <Td>{month.month}</Td>
                    <Td>{formatMoney(month.payments)}</Td>
                    <Td>{formatMoney(month.refunds)}</Td>
                    <Td>{formatMoney(month.net)}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <div className="space-y-6">
              <Card>
                <h2 className="mb-3 text-lg font-semibold">Bookings by status</h2>
                <Table headers={["Status", "Bookings"]}>
                  {data.bookingsByStatus.map((row) => (
                    <tr key={row.BookingStatus}>
                      <Td>
                        <StatusBadge status={row.BookingStatus} />
                      </Td>
                      <Td>{row.total}</Td>
                    </tr>
                  ))}
                </Table>
              </Card>
              <Card>
                <h2 className="mb-3 text-lg font-semibold">Top services</h2>
                <Table headers={["Service", "Jobs", "Agreed total"]}>
                  {data.topServices.map((row) => (
                    <tr key={row.ServiceName}>
                      <Td>{row.ServiceName}</Td>
                      <Td>{row.jobs}</Td>
                      <Td>{formatMoney(row.agreedTotal)}</Td>
                    </tr>
                  ))}
                </Table>
              </Card>
            </div>
          </div>
          <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 text-lg font-semibold">Upcoming shoots (14 days)</h2>
              <Table headers={["Date", "Job", "Photographer", "Status"]}>
                {data.upcomingShoots.map((row) => (
                  <tr key={row.TransactionID}>
                    <Td>
                      {formatDate(row.EventDate)}
                      <span className="block text-xs text-snow-500">
                        {row.PreferredStartTime.slice(0, 5)}
                      </span>
                    </Td>
                    <Td>
                      <Link to={`/staff/jobs/${row.TransactionID}`} className="link">
                        {row.ServiceName}
                      </Link>
                      <span className="block text-xs text-snow-500">{row.EventLocation}</span>
                    </Td>
                    <Td>{row.EmployeeName ?? "Unassigned"}</Td>
                    <Td>
                      <StatusBadge status={row.TransactionStatus} />
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card>
              <h2 className="mb-3 text-lg font-semibold">Employee workload</h2>
              <Table headers={["Employee", "Jobs held", "Completed (30 days)"]}>
                {data.workload.map((row) => (
                  <tr key={row.EmployeeID}>
                    <Td>{row.FullName}</Td>
                    <Td>{row.heldJobs}</Td>
                    <Td>{row.completedLast30Days}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
          <Card>
            <h2 className="mb-3 text-lg font-semibold">Largest unpaid balances</h2>
            <Table headers={["Invoice", "Customer", "Status", "Job", "Balance"]}>
              {data.unpaid.invoices.map((row) => (
                <tr key={row.InvoiceID}>
                  <Td>{row.InvoiceNumber}</Td>
                  <Td>{row.CustomerName}</Td>
                  <Td>{row.InvoiceStatus.replace("_", " ")}</Td>
                  <Td>{row.TransactionStatus.replaceAll("_", " ")}</Td>
                  <Td>{formatMoney(row.BalanceDue)}</Td>
                </tr>
              ))}
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card>
      <p className="text-sm text-snow-500">{label}</p>
      <p className="text-2xl font-semibold text-snow-900">{value}</p>
      {note && <p className="text-xs text-snow-500">{note}</p>}
    </Card>
  );
}
