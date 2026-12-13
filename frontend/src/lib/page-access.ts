import { matchRoutes } from "react-router";
import type { Me } from "../auth/types.ts";

// PAGE ACCESS
// The permissions that open each guarded page: any one of them is enough, and an empty list means any logged-in
// account. The router guards its pages with this table, and the login page uses it to decide whether the page
// someone was sent from is one the new account may open. The API checks the same permissions on every call.

const SUPPORT_USERS = ["support.create.own", "support.handle.assigned", "support.manage"];
const JOB_VIEWERS = ["job.view.pool", "job.update.own", "job.intervene", "transaction.manage"];
const STAFF_TRANSACTIONS = ["transaction.manage", "invoice.manage"];
const STAFF_BOOKINGS = ["booking.review", "quotation.manage", "transaction.manage"];

export const PAGE_ACCESS = {
  "/profile": [],
  "/account": ["booking.view.own"],
  "/bookings/new": ["booking.create.own"],
  "/bookings/:id": ["booking.view.own"],
  "/invoices/:id": ["booking.view.own"],
  "/payments/result": ["payment.create.own"],
  "/payments/fake-checkout": ["payment.create.own"],
  "/staff/jobs": ["job.view.pool"],
  "/staff/jobs/mine": ["job.claim", "job.update.own"],
  "/staff/jobs/:id": JOB_VIEWERS,
  "/support": ["support.create.own"],
  "/support/:id": SUPPORT_USERS,
  "/staff/support": ["support.manage", "support.handle.assigned"],
  "/staff/dashboard": ["report.view"],
  "/staff/feedback": ["report.view", "support.manage"],
  "/staff/audit": ["audit.view.business", "audit.view.all"],
  "/staff/cancellations": ["cancellation.review"],
  "/staff/refunds": ["refund.review"],
  "/staff/deliveries": ["delivery.review"],
  "/staff/payment-tickets": ["payticket.handle"],
  "/staff": ["booking.review", "job.view.pool"],
  "/staff/bookings": STAFF_BOOKINGS,
  "/staff/bookings/:id": STAFF_BOOKINGS,
  "/staff/transactions": STAFF_TRANSACTIONS,
  "/staff/transactions/:id": STAFF_TRANSACTIONS,
  "/staff/catalog": ["service.manage"],
  "/staff/employee-requests": ["employee.request"],
  "/admin/accounts": ["account.manage"],
  "/admin/employee-requests": ["employee.request.process"],
  "/admin/roles": ["role.manage"],
  "/admin/settings": ["config.manage"],
} satisfies Record<string, string[]>;

export type GuardedPath = keyof typeof PAGE_ACCESS;

export function holdsAnyOf(permissions: string[], anyOf: string[]): boolean {
  return anyOf.length === 0 || anyOf.some((permission) => permissions.includes(permission));
}

// Whether the account may open the page at `path`. A path outside the table is a public page.
export function canOpen(me: Me, path: string): boolean {
  const routes = Object.keys(PAGE_ACCESS).map((pattern) => ({ path: pattern }));
  const match = matchRoutes(routes, path)?.[0];
  return !match || holdsAnyOf(me.permissions, PAGE_ACCESS[match.route.path as GuardedPath]);
}
