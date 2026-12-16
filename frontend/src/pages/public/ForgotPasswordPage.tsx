import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { api } from "../../api/client.ts";
import { Alert, Button, Card, ErrorAlert, Field, Input, PageTitle } from "../../components/ui.tsx";
import { useSubmit } from "../../lib/useSubmit.ts";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { pending, error, run } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (await run(() => api.post("/auth/forgot-password", { email }))) setSent(true);
  }

  return (
    <div className="mx-auto max-w-md">
      <PageTitle>Forgot password</PageTitle>
      <Card>
        <Form error={error} className="space-y-4" onSubmit={onSubmit}>
          {sent && (
            <Alert kind="success">If the email belongs to an account, a reset link is on its way.</Alert>
          )}
          <ErrorAlert error={error} />
          <Field label="Email">
            <Input
              name="email"
              maxLength={255}
              autoComplete="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={pending}>
            Send reset link
          </Button>
        </Form>
      </Card>
    </div>
  );
}
