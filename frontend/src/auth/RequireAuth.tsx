import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { Loading } from "../components/ui.tsx";
import { useAuth } from "./useAuth.ts";

// Shows its page only to a logged-in account that holds at least one of the given permissions (an empty list
// lets in any account). A visitor is sent to the login page and comes back afterwards if the account may open it. The API checks the same permissions on every call; this
// guard only keeps the menus and pages tidy.
export function RequireAuth({ anyOf, children }: { anyOf?: string[]; children: ReactNode }) {
  const { me, can } = useAuth();
  const location = useLocation();

  if (me === undefined) return <Loading />;
  if (me === null) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (anyOf && anyOf.length > 0 && !anyOf.some(can))
    return <p className="text-red-700">You do not have access to this page.</p>;
  return <>{children}</>;
}
