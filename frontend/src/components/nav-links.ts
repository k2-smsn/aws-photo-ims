// MENU
// Each link appears only to accounts holding one of its permissions, the same codes the API checks.

export interface NavLink {
  to: string;
  label: string;
  anyOf: string[];
}

export const NAV_LINKS: NavLink[] = [
  { to: "/account", label: "My account", anyOf: ["booking.view.own"] },
  { to: "/support", label: "Help", anyOf: ["support.create.own"] },
  { to: "/staff/dashboard", label: "Dashboard", anyOf: ["report.view"] },
  {
    to: "/staff/bookings",
    label: "Bookings",
    anyOf: ["booking.review", "quotation.manage", "transaction.manage"],
  },
  { to: "/staff/jobs", label: "Job pool", anyOf: ["job.view.pool"] },
  { to: "/staff/jobs/mine", label: "My jobs", anyOf: ["job.claim", "job.update.own"] },
  { to: "/staff/deliveries", label: "Deliveries", anyOf: ["delivery.review"] },
  { to: "/staff/payment-tickets", label: "Cash tickets", anyOf: ["payticket.handle"] },
  { to: "/staff/transactions", label: "Transactions", anyOf: ["transaction.manage", "invoice.manage"] },
  { to: "/staff/cancellations", label: "Cancellations", anyOf: ["cancellation.review"] },
  { to: "/staff/refunds", label: "Refunds", anyOf: ["refund.review"] },
  { to: "/staff/support", label: "Support", anyOf: ["support.manage", "support.handle.assigned"] },
  { to: "/staff/catalog", label: "Catalog", anyOf: ["service.manage"] },
  { to: "/staff/employee-requests", label: "Request employee", anyOf: ["employee.request"] },
  { to: "/staff/feedback", label: "Feedback", anyOf: ["report.view"] },
  { to: "/staff/audit", label: "Audit log", anyOf: ["audit.view.business", "audit.view.all"] },
  { to: "/admin/accounts", label: "Accounts", anyOf: ["account.manage"] },
  { to: "/admin/employee-requests", label: "Employee requests", anyOf: ["employee.request.process"] },
  { to: "/admin/roles", label: "Roles", anyOf: ["role.manage"] },
  { to: "/admin/settings", label: "Settings", anyOf: ["config.manage"] },
];
