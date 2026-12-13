import { useState } from "react";
import { Form } from "../../components/form.tsx";
import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import {
  Button,
  Card,
  ErrorAlert,
  Field,
  PageTitle,
  Select,
  StatusBadge,
  TextArea,
} from "../../components/ui.tsx";
import { formatDateTime } from "../../lib/format.ts";
import type { SupportDetail } from "../../lib/support-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

// One support ticket for whoever may read it: the thread, a reply box, and the actions each side may take.
export function SupportTicketPage() {
  const { id } = useParams();
  const { me, can } = useAuth();
  const detail = useAsync(() => api.get<SupportDetail>(`/support-tickets/${id}`), [id]);
  const [message, setMessage] = useState("");
  const action = useSubmit();

  async function run(request: () => Promise<unknown>): Promise<boolean> {
    const done = Boolean(await action.run(request));
    if (done) await detail.reload();
    return done;
  }

  if (detail.error) return <ErrorAlert error={detail.error} />;
  if (!detail.data) return <p className="text-snow-500">Loading...</p>;
  const { ticket, messages } = detail.data;
  const isCustomer = me?.customer !== null && me?.customer !== undefined;
  const closed = ticket.TicketStatus === "CLOSED";

  async function reply(event: React.FormEvent) {
    event.preventDefault();
    if (await run(() => api.post(`/support-tickets/${ticket.SupportTicketID}/messages`, { message })))
      setMessage("");
  }

  return (
    <div className="space-y-6">
      <Link to={isCustomer ? "/support" : "/staff/support"} className="text-sm link">
        All tickets
      </Link>
      <PageTitle>{ticket.Subject}</PageTitle>
      <ErrorAlert error={action.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <p className="text-xs text-snow-500">
              {ticket.CustomerName}, {formatDateTime(ticket.CreatedAt)}
            </p>
            <p className="whitespace-pre-wrap">{ticket.Description}</p>
          </Card>
          {messages.map((entry) => (
            <Card
              key={entry.MessageID}
              className={entry.SenderUserID === me?.user.userId ? "bg-glacier-50" : ""}
            >
              <p className="text-xs text-snow-500">
                {entry.SenderRole === "CUSTOMER" ? "Customer" : `Studio (${entry.SenderEmail})`},{" "}
                {formatDateTime(entry.SentAt)}
              </p>
              <p className="whitespace-pre-wrap">{entry.MessageContent}</p>
            </Card>
          ))}
          {!closed && (
            <Form error={action.error} onSubmit={reply} className="space-y-2">
              <TextArea
                name="message"
                required
                aria-label="Your reply"
                rows={3}
                maxLength={5000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <Button type="submit" disabled={action.pending}>
                {action.pending ? "Sending..." : "Send reply"}
              </Button>
            </Form>
          )}
        </div>
        <Card className="space-y-3 text-sm">
          <div className="flex items-center justify-between">
            <span>Status</span>
            <StatusBadge status={ticket.TicketStatus} />
          </div>
          <p>Assigned to: {ticket.AssignedToEmail ?? "not yet"}</p>
          {ticket.BookingID && <p>About booking #{ticket.BookingID}</p>}
          {!isCustomer && ["OPEN", "IN_PROGRESS"].includes(ticket.TicketStatus) && (
            <Button onClick={() => run(() => api.post(`/support-tickets/${ticket.SupportTicketID}/resolve`))}>
              Mark resolved
            </Button>
          )}
          {isCustomer && !closed && (
            <Button
              variant="secondary"
              onClick={() => run(() => api.post(`/support-tickets/${ticket.SupportTicketID}/close`))}
            >
              Close ticket
            </Button>
          )}
          {can("support.manage") && !closed && <AssignBox ticketId={ticket.SupportTicketID} onAssign={run} />}
        </Card>
      </div>
    </div>
  );
}

function AssignBox({
  ticketId,
  onAssign,
}: {
  ticketId: number;
  onAssign: (request: () => Promise<unknown>) => Promise<unknown>;
}) {
  const staff = useAsync(() =>
    api.get<{ UserID: number; Email: string; RoleName: string }[]>("/support-tickets/staff"),
  );
  const [userId, setUserId] = useState("");
  return (
    <div className="space-y-2 border-t border-snow-200 pt-3">
      <Field label="Assign to">
        <Select name="userId" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Choose a person</option>
          {staff.data?.map((person) => (
            <option key={person.UserID} value={person.UserID}>
              {person.Email} ({person.RoleName.toLowerCase()})
            </option>
          ))}
        </Select>
      </Field>
      <Button
        variant="secondary"
        disabled={!userId}
        onClick={() =>
          onAssign(() => api.post(`/support-tickets/${ticketId}/assign`, { userId: Number(userId) }))
        }
      >
        Assign
      </Button>
    </div>
  );
}
