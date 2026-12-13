import { Link } from "react-router";
import { formatDateTime } from "../lib/format.ts";
import type { SupportTicket } from "../lib/support-types.ts";
import { StatusBadge, Table, Td } from "./ui.tsx";

export function SupportTable({
  tickets,
  showCustomer,
}: {
  tickets: SupportTicket[] | undefined;
  showCustomer: boolean;
}) {
  if (tickets?.length === 0) return <p className="text-gray-500">No tickets.</p>;
  const headers = ["Ticket", ...(showCustomer ? ["Customer"] : []), "Assigned to", "Status", "Opened"];
  return (
    <Table headers={headers}>
      {tickets?.map((ticket) => (
        <tr key={ticket.SupportTicketID}>
          <Td>
            <Link to={`/support/${ticket.SupportTicketID}`} className="text-blue-700 underline">
              {ticket.Subject}
            </Link>
            <span className="block text-xs text-gray-500">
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
