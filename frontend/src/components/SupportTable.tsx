import { Link } from "react-router";
import { formatDateTime } from "../lib/format.ts";
import type { SupportTicket } from "../lib/support-types.ts";
import { StatusBadge, Table, Td } from "./ui.tsx";

export function SupportTable({
  tickets,
  loading,
  showCustomer,
}: {
  tickets: SupportTicket[] | undefined;
  loading: boolean;
  showCustomer: boolean;
}) {
  if (tickets?.length === 0) return <p className="text-snow-500">No tickets.</p>;
  const headers = ["Ticket", ...(showCustomer ? ["Customer"] : []), "Assigned to", "Status", "Opened"];
  return (
    <Table headers={headers} loading={loading}>
      {tickets?.map((ticket) => (
        <tr key={ticket.SupportTicketID}>
          <Td>
            <Link to={`/support/${ticket.SupportTicketID}`} className="link">
              {ticket.Subject}
            </Link>
            <span className="block text-xs text-snow-500">
              #{ticket.SupportTicketID}
              {ticket.BookingID && `, booking #${ticket.BookingID}`}
            </span>
          </Td>
          {showCustomer && <Td>{ticket.CustomerName}</Td>}
          <Td>{ticket.AssignedToEmail ?? "Not yet"}</Td>
          <Td>
            <StatusBadge status={ticket.TicketStatus} />
          </Td>
          <Td>{formatDateTime(ticket.CreatedAt)}</Td>
        </tr>
      ))}
    </Table>
  );
}
