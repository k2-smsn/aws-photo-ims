import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client.ts";
import { PriceTag } from "../../components/PriceTag.tsx";
import { Button, Card, ErrorAlert, Field, Input, PageTitle, Select, TextArea } from "../../components/ui.tsx";
import type { Service } from "../../lib/catalog-types.ts";
import { EVENT_TYPES } from "../../lib/event-types.ts";
import { todayInManila } from "../../lib/format.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

// One form for both kinds of booking: a catalog service, or a custom request described in words.
export function BookingFormPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const services = useAsync(() => api.get<Service[]>("/catalog/services"));
  const [form, setForm] = useState({
    bookingType: params.get("type") === "custom" ? "CUSTOM" : "CATALOG",
    serviceId: params.get("serviceId") ?? "",
    customRequestDescription: "",
    eventType: "",
    eventDate: "",
    preferredStartTime: "",
    preferredEndTime: "",
    eventLocation: "",
    participantCount: "",
    customerInstructions: "",
  });
  const { pending, error, run } = useSubmit();
  const selected = services.data?.find((service) => String(service.ServiceID) === form.serviceId);

  function update(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const custom = form.bookingType === "CUSTOM";
    const body = {
      ...form,
      serviceId: custom ? null : Number(form.serviceId),
      customRequestDescription: custom ? form.customRequestDescription : null,
      participantCount: form.participantCount ? Number(form.participantCount) : null,
    };
    const result = await run(() => api.post<{ bookingId: number }>("/bookings", body));
    if (result) navigate(`/bookings/${result.bookingId}`);
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>Book a session</PageTitle>
      <Card>
        <Form error={error ?? services.error} className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
          <div className="sm:col-span-2">
            <ErrorAlert error={error ?? services.error} />
          </div>
          <div className="flex gap-6 text-sm sm:col-span-2">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={form.bookingType === "CATALOG"}
                onChange={() => update("bookingType", "CATALOG")}
              />
              A service from the catalog
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={form.bookingType === "CUSTOM"}
                onChange={() => update("bookingType", "CUSTOM")}
              />
              A custom request
            </label>
          </div>
          {form.bookingType === "CATALOG" ? (
            <div className="sm:col-span-2">
              <Field label="Service">
                <Select
                  name="serviceId"
                  required
                  value={form.serviceId}
                  onChange={(e) => update("serviceId", e.target.value)}
                >
                  <option value="">Choose a service...</option>
                  {services.data?.map((service) => (
                    <option key={service.ServiceID} value={service.ServiceID}>
                      {service.CategoryName}: {service.ServiceName}
                    </option>
                  ))}
                </Select>
              </Field>
              {selected && (
                <p className="mt-1 text-sm text-snow-600">
                  <PriceTag price={selected.BasePrice} pricingType={selected.PricingType} />
                  {selected.PricingType === "STARTING_AT" && " (the final price comes with a quotation)"}
                </p>
              )}
            </div>
          ) : (
            <div className="sm:col-span-2">
              <Field label="What do you need?">
                <TextArea
                  name="customRequestDescription"
                  maxLength={5000}
                  required
                  rows={4}
                  value={form.customRequestDescription}
                  onChange={(e) => update("customRequestDescription", e.target.value)}
                />
              </Field>
            </div>
          )}
          <Field label="Type of event">
            <Select
              name="eventType"
              required
              value={form.eventType}
              onChange={(e) => update("eventType", e.target.value)}
            >
              <option value="">Choose an occasion...</option>
              {EVENT_TYPES.map((eventType) => (
                <option key={eventType}>{eventType}</option>
              ))}
            </Select>
          </Field>
          <Field label="Event date">
            <Input
              name="eventDate"
              type="date"
              required
              min={nextDay(todayInManila())}
              value={form.eventDate}
              onChange={(e) => update("eventDate", e.target.value)}
            />
          </Field>
          <Field label="Start time">
            <Input
              name="preferredStartTime"
              type="time"
              required
              value={form.preferredStartTime}
              onChange={(e) => update("preferredStartTime", e.target.value)}
            />
          </Field>
          <Field label="End time">
            <Input
              name="preferredEndTime"
              type="time"
              required
              value={form.preferredEndTime}
              onChange={(e) => update("preferredEndTime", e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Location">
              <Input
                name="eventLocation"
                maxLength={255}
                required
                value={form.eventLocation}
                onChange={(e) => update("eventLocation", e.target.value)}
              />
            </Field>
          </div>
          <Field label="Number of guests (optional)">
            <Input
              name="participantCount"
              max={100000}
              type="number"
              min={1}
              value={form.participantCount}
              onChange={(e) => update("participantCount", e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Instructions (optional)">
              <TextArea
                name="customerInstructions"
                maxLength={5000}
                value={form.customerInstructions}
                onChange={(e) => update("customerInstructions", e.target.value)}
              />
            </Field>
          </div>
          <div className="flex items-center gap-4 sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Sending..." : "Send booking request"}
            </Button>
            <Link to="/services" className="text-sm link">
              Back to services
            </Link>
          </div>
        </Form>
      </Card>
    </div>
  );
}

function nextDay(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
