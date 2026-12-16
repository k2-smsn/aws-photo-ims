import { useState } from "react";
import { Form } from "../../components/form.tsx";
import { useNavigate } from "react-router";
import { api } from "../../api/client.ts";
import { SupportTable } from "../../components/SupportTable.tsx";
import { Button, Card, ErrorAlert, Field, Input, PageTitle, Select, TextArea } from "../../components/ui.tsx";
import type { SupportTicket } from "../../lib/support-types.ts";
import type { Transaction } from "../../lib/transaction-types.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export function MySupportPage() {
  const tickets = useAsync(() => api.get<SupportTicket[]>("/support-tickets/mine"));
  const transactions = useAsync(() => api.get<Transaction[]>("/transactions/mine"));
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const action = useSubmit();
  const navigate = useNavigate();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const body = { subject, description, transactionId: transactionId ? Number(transactionId) : null };
    const created = await action.run(() => api.post<{ ticketId: number }>("/support-tickets", body));
    if (created) navigate(`/support/${created.ticketId}`);
  }

  return (
    <div className="space-y-6">
      <PageTitle>Help and support</PageTitle>
      <Card>
        <Form error={action.error} onSubmit={submit} className="space-y-3">
          <h2 className="text-lg font-semibold">Ask the studio</h2>
          <ErrorAlert error={action.error} />
          <Field label="Subject">
            <Input
              name="subject"
              required
              maxLength={200}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </Field>
          <Field label="About a booking (optional)">
            <Select
              name="transactionId"
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value)}
            >
              <option value="">General question</option>
              {transactions.data?.map((row) => (
                <option key={row.TransactionID} value={row.TransactionID}>
                  Booking #{row.BookingID}, {row.ServiceNameSnapshot ?? row.EventType} ({row.EventDate})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Message">
            <TextArea
              name="description"
              required
              rows={4}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={action.pending}>
            Send
          </Button>
        </Form>
      </Card>
      <ErrorAlert error={tickets.error} />
      <SupportTable tickets={tickets.data} loading={tickets.loading} showCustomer={false} />
    </div>
  );
}
