import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { useDialog } from "../../components/dialog-context.ts";
import { Link, useParams } from "react-router";
import { api } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { BookingSummary } from "../../components/booking/BookingSummary.tsx";
import { QuotationView } from "../../components/booking/QuotationView.tsx";
import { StatusTimeline } from "../../components/booking/StatusTimeline.tsx";
import { Alert, Button, Card, ErrorAlert, Field, Input, PageTitle } from "../../components/ui.tsx";
import { timeRange, type BookingDetail, type Proposal } from "../../lib/booking-types.ts";
import { formatDate, formatMoney, todayInManila } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export function StaffBookingDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const detail = useAsync(() => api.get<BookingDetail>(`/bookings/${id}`), [id]);
  const action = useSubmit();
  const dialog = useDialog();
  const [message, setMessage] = useState("");

  async function act(path: string, body: unknown, done: string): Promise<boolean> {
    setMessage("");
    const ok = Boolean(await action.run(() => api.post(path, body)));
    if (ok) {
      setMessage(done);
      await detail.reload();
    }
    return ok;
  }

  if (detail.error) return <ErrorAlert error={detail.error} />;
  if (!detail.data) return <p className="text-snow-500">Loading...</p>;
  const { booking, statusHistory, proposals, quotations } = detail.data;
  const status = booking.BookingStatus;

  return (
    <div className="space-y-6">
      <Link to="/staff/bookings" className="text-sm link">
        All bookings
      </Link>
      <PageTitle>Booking #{booking.BookingID}</PageTitle>
      {message && <Alert kind="success">{message}</Alert>}
      <ErrorAlert error={action.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <BookingSummary booking={booking} showCustomer />
          {can("booking.review") && (status === "PENDING_REVIEW" || status === "AWAITING_QUOTATION") && (
            <Card className="space-y-3">
              <h2 className="text-lg font-semibold">Review</h2>
              <div className="flex flex-wrap gap-2">
                {status === "PENDING_REVIEW" && (
                  <Button
                    onClick={() => act(`/bookings/${booking.BookingID}/approve`, {}, "Booking approved.")}
                  >
                    Approve
                  </Button>
                )}
                <Button
                  variant="danger"
                  onClick={async () => {
                    const reason = await dialog.prompt({
                      title: "Reject this booking",
                      label: "Reason for rejecting this booking",
                      maxLength: 500,
                      hint: "The customer sees this reason.",
                      multiline: true,
                      required: true,
                      confirmLabel: "Reject booking",
                      danger: true,
                    });
                    if (reason)
                      void act(`/bookings/${booking.BookingID}/reject`, { reason }, "Booking rejected.");
                  }}
                >
                  Reject
                </Button>
              </div>
              {status === "PENDING_REVIEW" && (
                <ProposeScheduleForm
                  error={action.error}
                  onPropose={(body) =>
                    act(`/bookings/${booking.BookingID}/propose-schedule`, body, "Schedule proposed.")
                  }
                />
              )}
            </Card>
          )}
          {can("quotation.manage") && (
            <QuotationPanel
              error={action.error}
              status={status}
              quotations={quotations}
              onCreate={(items) =>
                act(`/bookings/${booking.BookingID}/quotations`, { items }, "Draft saved.")
              }
              onSend={(quotationId) => act(`/bookings/quotations/${quotationId}/send`, {}, "Quotation sent.")}
            />
          )}
          {proposals.length > 0 && <ProposalHistory proposals={proposals} />}
        </div>
        <StatusTimeline history={statusHistory} />
      </div>
    </div>
  );
}

function ProposeScheduleForm({
  error,
  onPropose,
}: {
  error: unknown;
  onPropose: (body: unknown) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ eventDate: "", startTime: "", endTime: "" });

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (await onPropose(form)) setForm({ eventDate: "", startTime: "", endTime: "" });
  }

  return (
    <Form
      error={error}
      className="flex flex-wrap items-end gap-3 border-t border-snow-100 pt-3"
      onSubmit={onSubmit}
    >
      <Field label="Propose date">
        <Input
          name="eventDate"
          type="date"
          required
          min={todayInManila()}
          value={form.eventDate}
          onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
        />
      </Field>
      <Field label="Start">
        <Input
          name="startTime"
          type="time"
          required
          value={form.startTime}
          onChange={(e) => setForm({ ...form, startTime: e.target.value })}
        />
      </Field>
      <Field label="End">
        <Input
          name="endTime"
          type="time"
          required
          value={form.endTime}
          onChange={(e) => setForm({ ...form, endTime: e.target.value })}
        />
      </Field>
      <Button type="submit" variant="secondary">
        Propose schedule
      </Button>
    </Form>
  );
}

interface ItemDraft {
  description: string;
  quantity: string;
  unitPrice: string;
}

const EMPTY_ITEM: ItemDraft = { description: "", quantity: "1", unitPrice: "" };

function QuotationPanel({
  error,
  status,
  quotations,
  onCreate,
  onSend,
}: {
  error: unknown;
  status: string;
  quotations: BookingDetail["quotations"];
  onCreate: (items: unknown[]) => Promise<boolean>;
  onSend: (quotationId: number) => Promise<boolean>;
}) {
  const [items, setItems] = useState<ItemDraft[]>([EMPTY_ITEM]);
  const canQuote = status === "AWAITING_QUOTATION";
  if (!canQuote && quotations.length === 0) return null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const body = items.map((item) => ({ ...item, quantity: Number(item.quantity) }));
    if (await onCreate(body)) setItems([EMPTY_ITEM]);
  }

  function updateItem(index: number, field: keyof ItemDraft, value: string) {
    setItems(items.map((item, position) => (position === index ? { ...item, [field]: value } : item)));
  }

  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Quotations</h2>
      {[...quotations].reverse().map((quotation) => (
        <QuotationView key={quotation.QuotationID} quotation={quotation}>
          {quotation.QuotationStatus === "DRAFT" && canQuote && (
            <Button onClick={() => onSend(quotation.QuotationID)}>Send to customer</Button>
          )}
        </QuotationView>
      ))}
      {canQuote && (
        <Form error={error} className="space-y-3 border-t border-snow-100 pt-3" onSubmit={onSubmit}>
          <p className="text-sm font-medium">New version</p>
          {items.map((item, index) => (
            <div key={index} className="grid grid-cols-12 gap-2">
              <div className="col-span-6">
                <Input
                  required
                  aria-label={`Item ${index + 1} description`}
                  maxLength={255}
                  placeholder="Description"
                  value={item.description}
                  onChange={(e) => updateItem(index, "description", e.target.value)}
                />
              </div>
              <div className="col-span-2">
                <Input
                  required
                  aria-label={`Item ${index + 1} quantity`}
                  max={10000}
                  type="number"
                  min={1}
                  value={item.quantity}
                  onChange={(e) => updateItem(index, "quantity", e.target.value)}
                />
              </div>
              <div className="col-span-3">
                <Input
                  required
                  aria-label={`Item ${index + 1} unit price`}
                  maxLength={12}
                  inputMode="decimal"
                  pattern="\d+(\.\d{1,2})?"
                  title="An amount such as 1500 or 1500.00"
                  placeholder="Unit price"
                  value={item.unitPrice}
                  onChange={(e) => updateItem(index, "unitPrice", e.target.value)}
                />
              </div>
              <button
                type="button"
                className="col-span-1 text-sm text-red-700"
                onClick={() => setItems(items.filter((_, position) => position !== index))}
              >
                Remove
              </button>
            </div>
          ))}
          <p className="text-sm text-snow-600">Total: {formatMoney(draftTotal(items))}</p>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => setItems([...items, EMPTY_ITEM])}>
              Add item
            </Button>
            <Button type="submit">Save draft</Button>
          </div>
        </Form>
      )}
    </Card>
  );
}

// A preview only; the API computes the real total in centavos.
function draftTotal(items: ItemDraft[]): string {
  const centavos = items.reduce((sum, item) => {
    const [whole = "0", fraction = ""] = item.unitPrice.split(".");
    const unit = (Number(whole) || 0) * 100 + (Number(fraction.padEnd(2, "0").slice(0, 2)) || 0);
    return sum + unit * (Number(item.quantity) || 0);
  }, 0);
  return `${Math.floor(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}

function ProposalHistory({ proposals }: { proposals: Proposal[] }) {
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">Schedule proposals</h2>
      <ul className="space-y-2 text-sm">
        {proposals.map((proposal) => (
          <li key={proposal.ScheduleHistoryID}>
            {formatDate(proposal.PreviousEventDate)}{" "}
            {timeRange(proposal.PreviousStartTime, proposal.PreviousEndTime)} to{" "}
            {formatDate(proposal.ProposedEventDate)}{" "}
            {timeRange(proposal.ProposedStartTime, proposal.ProposedEndTime)}:{" "}
            <strong>{proposal.ProposalStatus}</strong>
          </li>
        ))}
      </ul>
    </Card>
  );
}
