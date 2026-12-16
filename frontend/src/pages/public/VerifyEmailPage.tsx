import { useEffect, useRef, useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { Link, useSearchParams } from "react-router";
import { api } from "../../api/client.ts";
import { Alert, Button, Card, ErrorAlert, Field, Input, PageTitle } from "../../components/ui.tsx";
import { useSubmit } from "../../lib/useSubmit.ts";

// With a token in the address the page verifies it at once; without one it offers to resend the link.
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  return token ? <VerifyToken token={token} /> : <ResendLink initialEmail={params.get("email") ?? ""} />;
}

function VerifyToken({ token }: { token: string }) {
  const { error, run } = useSubmit();
  const [verified, setVerified] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run(() => api.post("/auth/verify-email", { token })).then((result) => setVerified(Boolean(result)));
  }, [token, run]);

  return (
    <div className="mx-auto max-w-md space-y-4">
      <PageTitle>Email verification</PageTitle>
      {verified && (
        <Alert kind="success">
          Your email is verified.{" "}
          <Link to="/login" className="underline">
            Log in
          </Link>
        </Alert>
      )}
      <ErrorAlert error={error} />
      {Boolean(error) && (
        <Link to="/verify-email" className="text-sm link">
          Send a new link
        </Link>
      )}
      {!verified && !error && <p className="text-snow-500">Verifying...</p>}
    </div>
  );
}

function ResendLink({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const { pending, error, run } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (await run(() => api.post("/auth/resend-verification", { email }))) setSent(true);
  }

  return (
    <div className="mx-auto max-w-md">
      <PageTitle>Resend verification link</PageTitle>
      <Card>
        <Form error={error} className="space-y-4" onSubmit={onSubmit}>
          {sent && (
            <Alert kind="success">
              If the email belongs to an unverified account, a new link is on its way.
            </Alert>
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
            Send link
          </Button>
        </Form>
      </Card>
    </div>
  );
}
