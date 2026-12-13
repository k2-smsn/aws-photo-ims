import type { Me } from "../auth/types.ts";

// The first page after login depends on what the account may do.
export function homePathFor(me: Me): string {
  if (me.permissions.includes("account.manage")) return "/admin/accounts";
  if (me.permissions.includes("report.view")) return "/staff/dashboard";
  if (me.permissions.includes("booking.review")) return "/staff/bookings";
  if (me.permissions.includes("job.view.pool")) return "/staff/jobs";
  return "/account";
}
