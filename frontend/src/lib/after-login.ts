import type { Me } from "../auth/types.ts";
import { homePathFor } from "./home-path.ts";
import { canOpen } from "./page-access.ts";

// Where to go after logging in: back to the page that asked for a login when this account may open it, otherwise
// the account's own first page. Only paths inside this site are followed.
export function pathAfterLogin(me: Me, next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return homePathFor(me);
  const path = new URL(next, window.location.origin).pathname;
  return canOpen(me, path) ? next : homePathFor(me);
}
