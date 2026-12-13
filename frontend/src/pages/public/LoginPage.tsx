import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiError } from "../../api/client.ts";
import { useAuth } from "../../auth/useAuth.ts";
import { Button, Card, ErrorAlert, Field, Input, PageTitle } from "../../components/ui.tsx";
import { homePathFor } from "../../lib/home-path.ts";
import { useSubmit } from "../../lib/useSubmit.ts";

export function LoginPage() {
  const { logIn } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { pending, error, run } = useSubmit();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const me = await run(() => logIn(email, password));
    if (me) navigate(params.get("next") ?? homePathFor(me), { replace: true });
  }

  const unverified = error instanceof ApiError && error.code === "EMAIL_NOT_VERIFIED";

  return (
    <div className="mx-auto max-w-md">
      <PageTitle>Log in</PageTitle>
      <Card>
        <form className="space-y-4" onSubmit={onSubmit}>
          <ErrorAlert error={error} />
          {unverified && (
            <Link
              to={`/verify-email?email=${encodeURIComponent(email)}`}
              className="text-sm text-blue-700 underline"
            >
              Send me a new verification link
            </Link>
          )}
          <Field label="Email">
            <Input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Logging in..." : "Log in"}
          </Button>
          <div className="flex justify-between text-sm">
            <Link to="/forgot-password" className="text-blue-700 underline">
              Forgot password?
            </Link>
            <Link to="/register" className="text-blue-700 underline">
              Create an account
            </Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
