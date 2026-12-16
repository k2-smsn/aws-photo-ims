import { useState, type FormEvent } from "react";
import { Form } from "../../components/form.tsx";
import { Link, useSearchParams } from "react-router";
import { api } from "../../api/client.ts";
import { Alert, Button, Card, ErrorAlert, Field, PasswordInput, PageTitle } from "../../components/ui.tsx";
import { useSubmit } from "../../lib/useSubmit.ts";

// Used both for a forgotten password and for the first password of a new staff account.
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saved, setSaved] = useState(false);
  const { pending, error, run, setError } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setError(new Error("The passwords do not match"));
      return;
    }
    if (await run(() => api.post("/auth/reset-password", { token, password }))) setSaved(true);
  }

  if (saved) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <PageTitle>Password saved</PageTitle>
        <Alert kind="success">
          You can now{" "}
          <Link to="/login" className="underline">
            log in
          </Link>
          .
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <PageTitle>Choose a password</PageTitle>
      <Card>
        <Form error={error} className="space-y-4" onSubmit={onSubmit}>
          {!token && <Alert>This page needs the link from your email.</Alert>}
          {error instanceof Error && error.message === "The passwords do not match" ? (
            <Alert>{error.message}</Alert>
          ) : (
            <ErrorAlert error={error} />
          )}
          <Field label="New password" hint="At least 8 characters">
            <PasswordInput
              name="password"
              maxLength={72}
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label="Repeat the password">
            <PasswordInput
              name="confirm"
              maxLength={72}
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={pending || !token}>
            Save password
          </Button>
        </Form>
      </Card>
    </div>
  );
}
