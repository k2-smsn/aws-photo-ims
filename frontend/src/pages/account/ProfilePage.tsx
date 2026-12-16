import { PHONE_FIELD } from "../../lib/field-rules.ts";
import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { api } from "../../api/client.ts";
import type { Me } from "../../auth/types.ts";
import { useAuth } from "../../auth/useAuth.ts";
import {
  Alert,
  Button,
  Card,
  ErrorAlert,
  Field,
  Input,
  PasswordInput,
  PageTitle,
} from "../../components/ui.tsx";
import { useSubmit } from "../../lib/useSubmit.ts";

export function ProfilePage() {
  const { me } = useAuth();
  if (!me) return null;
  return (
    <div className="space-y-6">
      <PageTitle>My profile</PageTitle>
      <Card>
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <dt className="text-snow-500">Email</dt>
          <dd>{me.user.email}</dd>
          <dt className="text-snow-500">Role</dt>
          <dd>{me.user.role}</dd>
          {me.employee && (
            <>
              <dt className="text-snow-500">Employee profile</dt>
              <dd>
                {me.employee.FullName}
                {me.employee.JobTitle ? `, ${me.employee.JobTitle}` : ""}{" "}
                {me.employee.IsActive ? "" : "(inactive)"}
              </dd>
            </>
          )}
        </dl>
      </Card>
      {me.customer && <CustomerProfileForm me={me} />}
      <ChangePasswordForm />
    </div>
  );
}

function CustomerProfileForm({ me }: { me: Me }) {
  const { setMe } = useAuth();
  const customer = me.customer!;
  const [form, setForm] = useState({
    fullName: customer.FullName,
    phoneNumber: customer.PhoneNumber ?? "",
    address: customer.Address ?? "",
  });
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    const result = await run(() => api.put<Me>("/auth/profile", form));
    if (result) {
      setMe(result);
      setSaved(true);
    }
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">Contact details</h2>
      <Form error={error} className="space-y-4" onSubmit={onSubmit}>
        {saved && <Alert kind="success">Saved.</Alert>}
        <ErrorAlert error={error} />
        <Field label="Full name">
          <Input
            name="fullName"
            maxLength={150}
            autoComplete="name"
            required
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          />
        </Field>
        <Field label="Phone number">
          <Input
            name="phoneNumber"
            {...PHONE_FIELD}
            value={form.phoneNumber}
            onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
          />
        </Field>
        <Field label="Address">
          <Input
            name="address"
            maxLength={255}
            autoComplete="street-address"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
          />
        </Field>
        <Button type="submit" disabled={pending}>
          Save
        </Button>
      </Form>
    </Card>
  );
}

function ChangePasswordForm() {
  const [form, setForm] = useState({ currentPassword: "", newPassword: "" });
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    if (await run(() => api.post("/auth/change-password", form))) {
      setSaved(true);
      setForm({ currentPassword: "", newPassword: "" });
    }
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">Change password</h2>
      <Form error={error} className="space-y-4" onSubmit={onSubmit}>
        {saved && <Alert kind="success">Password changed.</Alert>}
        <ErrorAlert error={error} />
        <Field label="Current password">
          <PasswordInput
            name="currentPassword"
            maxLength={200}
            required
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
          />
        </Field>
        <Field label="New password" hint="At least 8 characters">
          <PasswordInput
            name="newPassword"
            maxLength={72}
            required
            minLength={8}
            autoComplete="new-password"
            value={form.newPassword}
            onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
          />
        </Field>
        <Button type="submit" disabled={pending}>
          Change password
        </Button>
      </Form>
    </Card>
  );
}
