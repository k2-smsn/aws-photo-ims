import { PHONE_FIELD } from "../../lib/field-rules.ts";
import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { Link } from "react-router";
import { api } from "../../api/client.ts";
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

export function RegisterPage() {
  const [form, setForm] = useState({ fullName: "", email: "", password: "", phoneNumber: "", address: "" });
  const [done, setDone] = useState(false);
  const { pending, error, run } = useSubmit();

  function update(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = await run(() => api.post("/auth/register", form));
    if (result) setDone(true);
  }

  if (done) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <PageTitle>Check your email</PageTitle>
        <Alert kind="success">
          We sent a verification link to {form.email}. Open it to activate your account, then log in.
        </Alert>
        <Link to={`/verify-email?email=${encodeURIComponent(form.email)}`} className="text-sm link">
          Did not get it? Send it again
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <PageTitle>Create an account</PageTitle>
      <Card>
        <Form error={error} className="space-y-4" onSubmit={onSubmit}>
          <ErrorAlert error={error} />
          <Field label="Full name">
            <Input
              name="fullName"
              maxLength={150}
              autoComplete="name"
              required
              value={form.fullName}
              onChange={(e) => update("fullName", e.target.value)}
            />
          </Field>
          <Field label="Email">
            <Input
              name="email"
              maxLength={255}
              type="email"
              required
              autoComplete="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
            />
          </Field>
          <Field label="Password" hint="At least 8 characters">
            <PasswordInput
              name="password"
              maxLength={72}
              required
              minLength={8}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => update("password", e.target.value)}
            />
          </Field>
          <Field label="Phone number (optional)">
            <Input
              name="phoneNumber"
              {...PHONE_FIELD}
              value={form.phoneNumber}
              onChange={(e) => update("phoneNumber", e.target.value)}
            />
          </Field>
          <Field label="Address (optional)">
            <Input
              name="address"
              maxLength={255}
              autoComplete="street-address"
              value={form.address}
              onChange={(e) => update("address", e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Creating..." : "Create account"}
          </Button>
          <p className="text-sm">
            Already registered?{" "}
            <Link to="/login" className="link">
              Log in
            </Link>
          </p>
        </Form>
      </Card>
    </div>
  );
}
