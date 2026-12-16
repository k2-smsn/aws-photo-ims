import { useState } from "react";
import { Form } from "./form.tsx";
import { useDialog } from "./dialog-context.ts";
import { api } from "../api/client.ts";
import { useAuth } from "../auth/useAuth.ts";
import { deliveryLabel, type Delivery, type UploadTicket } from "../lib/delivery-types.ts";
import { openDelivery } from "../lib/download.ts";
import { formatDateTime } from "../lib/format.ts";
import { uploadFile } from "../lib/upload.ts";
import { useAsync } from "../lib/useAsync.ts";
import { useSubmit } from "../lib/useSubmit.ts";
import { Alert, Button, Card, ErrorAlert, Field, Input, StatusBadge } from "./ui.tsx";

// Deliveries of one job: the assigned employee submits a `.zip` or a link; a delivery reviewer asks for a revision
// or releases the latest submission, with a payment override when the invoice is not paid.
export function DeliveryPanel({
  jobId,
  canSubmit,
  onChange,
}: {
  jobId: number;
  canSubmit: boolean;
  onChange: () => Promise<void>;
}) {
  const deliveries = useAsync(() => api.get<Delivery[]>(`/jobs/${jobId}/deliveries`), [jobId]);
  const refresh = async () => {
    await deliveries.reload();
    await onChange();
  };

  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Delivery</h2>
      <ErrorAlert error={deliveries.error} />
      {canSubmit && <SubmitForm jobId={jobId} onSubmitted={refresh} />}
      {deliveries.data?.length === 0 && <p className="text-sm text-snow-500">Nothing submitted yet.</p>}
      <ul className="space-y-3">
        {deliveries.data?.map((delivery) => (
          <DeliveryItem key={delivery.DeliveryID} delivery={delivery} onChange={refresh} />
        ))}
      </ul>
    </Card>
  );
}

function SubmitForm({ jobId, onSubmitted }: { jobId: number; onSubmitted: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);
  const action = useSubmit();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setDone(false);
    const ok = await action.run(async () => {
      const target = file ? { storageKey: await sendFile(jobId, file, setProgress) } : { deliveryUrl: link };
      return api.post(`/jobs/${jobId}/deliveries`, target);
    });
    setProgress(null);
    if (ok) {
      setDone(true);
      setFile(null);
      setFileInputKey((key) => key + 1);
      setLink("");
      await onSubmitted();
    }
  }

  return (
    <Form error={action.error} onSubmit={submit} className="space-y-3 rounded-md bg-snow-50 p-4">
      <p className="text-sm text-snow-600">
        Submit one .zip file, or one link such as a shared Google Drive folder.
      </p>
      {done && <Alert kind="success">Delivery submitted for review.</Alert>}
      <ErrorAlert error={action.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label=".zip file">
          <Input
            key={fileInputKey}
            type="file"
            accept=".zip,application/zip"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </Field>
        <Field label="Or a link">
          <Input
            name="deliveryUrl"
            maxLength={1000}
            type="url"
            placeholder="https://"
            value={link}
            disabled={file !== null}
            onChange={(e) => setLink(e.target.value)}
          />
        </Field>
      </div>
      {progress !== null && <p className="text-sm">Uploading... {progress}%</p>}
      <Button type="submit" disabled={action.pending || (!file && !link)}>
        {action.pending ? "Submitting..." : "Submit delivery"}
      </Button>
    </Form>
  );
}

async function sendFile(jobId: number, file: File, onProgress: (percent: number) => void): Promise<string> {
  const ticket = await api.post<UploadTicket>(`/jobs/${jobId}/delivery-upload`, {
    fileName: file.name,
    size: file.size,
  });
  await uploadFile(ticket.uploadUrl, file, onProgress);
  return ticket.storageKey;
}

function DeliveryItem({ delivery, onChange }: { delivery: Delivery; onChange: () => Promise<void> }) {
  const { can } = useAuth();
  const invoicePaid = delivery.InvoiceStatus === "PAID";
  const action = useSubmit();
  const dialog = useDialog();
  const reviewable = can("delivery.review") && delivery.DeliveryStatus === "SUBMITTED";

  async function release() {
    let body: object = {};
    if (!invoicePaid) {
      const reason = await dialog.prompt({
        title: "Release before full payment",
        label: "Reason for releasing anyway (payment override)",
        maxLength: 500,
        hint: "The invoice is not fully paid. The override and its reason go to the audit log.",
        multiline: true,
        required: true,
        confirmLabel: "Release with override",
        danger: true,
      });
      if (!reason) return;
      body = { override: true, reason };
    }
    if (await action.run(() => api.post(`/deliveries/${delivery.DeliveryID}/release`, body)))
      await onChange();
  }

  async function revise() {
    const reason = await dialog.prompt({
      title: "Ask for a revision",
      label: "What should the employee change?",
      maxLength: 500,
      multiline: true,
      required: true,
      confirmLabel: "Send to employee",
    });
    if (
      reason &&
      (await action.run(() => api.post(`/deliveries/${delivery.DeliveryID}/revision`, { reason })))
    )
      await onChange();
  }

  return (
    <li className="space-y-2 border-t border-snow-200 pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-all">
          {deliveryLabel(delivery)}
          <span className="block text-xs text-snow-500">
            {formatDateTime(delivery.SubmittedAt)} by {delivery.SubmittedByEmail}
          </span>
        </span>
        <StatusBadge status={delivery.DeliveryStatus} />
      </div>
      {delivery.IsPaymentOverride ? (
        <p className="text-glow-700">Released before full payment: {delivery.OverrideReason}</p>
      ) : null}
      <ErrorAlert error={action.error} />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => action.run(() => openDelivery(delivery.DeliveryID))}>
          {delivery.DeliveryURL ? "Open link" : "Download"}
        </Button>
        {reviewable && (
          <>
            <Button disabled={action.pending} onClick={release}>
              {invoicePaid ? "Release to customer" : "Release with override"}
            </Button>
            <Button variant="secondary" disabled={action.pending} onClick={revise}>
              Ask for revision
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
