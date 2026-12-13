import type { ReactNode } from "react";
import { createBrowserRouter } from "react-router";
import { RequireAuth } from "./auth/RequireAuth.tsx";
import { Layout } from "./components/Layout.tsx";
import { ProfilePage } from "./pages/account/ProfilePage.tsx";
import { AccountsPage } from "./pages/admin/AccountsPage.tsx";
import { EmployeeRequestsPage } from "./pages/admin/EmployeeRequestsPage.tsx";
import { RolesPage } from "./pages/admin/RolesPage.tsx";
import { SettingsPage } from "./pages/admin/SettingsPage.tsx";
import { BookingDetailPage } from "./pages/customer/BookingDetailPage.tsx";
import { BookingFormPage } from "./pages/customer/BookingFormPage.tsx";
import { InvoicePage } from "./pages/customer/InvoicePage.tsx";
import { MySupportPage } from "./pages/support/MySupportPage.tsx";
import { StaffSupportPage } from "./pages/support/StaffSupportPage.tsx";
import { SupportTicketPage } from "./pages/support/SupportTicketPage.tsx";
import { FakeCheckoutPage } from "./pages/payments/FakeCheckoutPage.tsx";
import { PaymentResultPage } from "./pages/payments/PaymentResultPage.tsx";
import { CancellationsPage } from "./pages/staff/CancellationsPage.tsx";
import { AuditLogPage } from "./pages/staff/AuditLogPage.tsx";
import { DashboardPage } from "./pages/staff/DashboardPage.tsx";
import { FeedbackPage } from "./pages/staff/FeedbackPage.tsx";
import { DeliveryQueuePage } from "./pages/staff/DeliveryQueuePage.tsx";
import { JobDetailPage } from "./pages/staff/JobDetailPage.tsx";
import { JobPoolPage } from "./pages/staff/JobPoolPage.tsx";
import { MyJobsPage } from "./pages/staff/MyJobsPage.tsx";
import { PaymentTicketsPage } from "./pages/staff/PaymentTicketsPage.tsx";
import { MyBookingsPage } from "./pages/customer/MyBookingsPage.tsx";
import { CatalogPage } from "./pages/public/CatalogPage.tsx";
import { ForgotPasswordPage } from "./pages/public/ForgotPasswordPage.tsx";
import { HomePage } from "./pages/public/HomePage.tsx";
import { LoginPage } from "./pages/public/LoginPage.tsx";
import { NotFoundPage } from "./pages/public/NotFoundPage.tsx";
import { RegisterPage } from "./pages/public/RegisterPage.tsx";
import { ResetPasswordPage } from "./pages/public/ResetPasswordPage.tsx";
import { ServiceDetailPage } from "./pages/public/ServiceDetailPage.tsx";
import { VerifyEmailPage } from "./pages/public/VerifyEmailPage.tsx";
import { BookingQueuePage } from "./pages/staff/BookingQueuePage.tsx";
import { CatalogManagePage } from "./pages/staff/CatalogManagePage.tsx";
import { RefundsPage } from "./pages/staff/RefundsPage.tsx";
import { StaffBookingDetailPage } from "./pages/staff/StaffBookingDetailPage.tsx";
import { TransactionDetailPage } from "./pages/staff/TransactionDetailPage.tsx";
import { TransactionsPage } from "./pages/staff/TransactionsPage.tsx";
import { RequestEmployeePage } from "./pages/staff/RequestEmployeePage.tsx";
import { StaffHomePage } from "./pages/staff/StaffHomePage.tsx";

const SUPPORT_USERS = ["support.create.own", "support.handle.assigned", "support.manage"];
const JOB_VIEWERS = ["job.view.pool", "job.update.own", "job.intervene", "transaction.manage"];
const STAFF_TRANSACTIONS = ["transaction.manage", "invoice.manage"];
const STAFF_BOOKINGS = ["booking.review", "quotation.manage", "transaction.manage"];

// Every page renders inside the shared layout. Guarded pages name the permissions that open them.
function guard(anyOf: string[] | undefined, page: ReactNode) {
  return <RequireAuth anyOf={anyOf}>{page}</RequireAuth>;
}

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/login", element: <LoginPage /> },
      { path: "/register", element: <RegisterPage /> },
      { path: "/verify-email", element: <VerifyEmailPage /> },
      { path: "/forgot-password", element: <ForgotPasswordPage /> },
      { path: "/reset-password", element: <ResetPasswordPage /> },
      { path: "/services", element: <CatalogPage /> },
      { path: "/services/:id", element: <ServiceDetailPage /> },
      { path: "/profile", element: guard(undefined, <ProfilePage />) },
      { path: "/account", element: guard(["booking.view.own"], <MyBookingsPage />) },
      { path: "/bookings/new", element: guard(["booking.create.own"], <BookingFormPage />) },
      { path: "/bookings/:id", element: guard(["booking.view.own"], <BookingDetailPage />) },
      { path: "/invoices/:id", element: guard(["booking.view.own"], <InvoicePage />) },
      { path: "/payments/result", element: guard(["payment.create.own"], <PaymentResultPage />) },
      { path: "/payments/fake-checkout", element: guard(["payment.create.own"], <FakeCheckoutPage />) },
      { path: "/staff/jobs", element: guard(["job.view.pool"], <JobPoolPage />) },
      { path: "/staff/jobs/mine", element: guard(["job.claim", "job.update.own"], <MyJobsPage />) },
      { path: "/staff/jobs/:id", element: guard(JOB_VIEWERS, <JobDetailPage />) },
      { path: "/support", element: guard(["support.create.own"], <MySupportPage />) },
      { path: "/support/:id", element: guard(SUPPORT_USERS, <SupportTicketPage />) },
      {
        path: "/staff/support",
        element: guard(["support.manage", "support.handle.assigned"], <StaffSupportPage />),
      },
      { path: "/staff/dashboard", element: guard(["report.view"], <DashboardPage />) },
      { path: "/staff/feedback", element: guard(["report.view", "support.manage"], <FeedbackPage />) },
      { path: "/staff/audit", element: guard(["audit.view.business", "audit.view.all"], <AuditLogPage />) },
      { path: "/staff/cancellations", element: guard(["cancellation.review"], <CancellationsPage />) },
      { path: "/staff/refunds", element: guard(["refund.review"], <RefundsPage />) },
      { path: "/staff/deliveries", element: guard(["delivery.review"], <DeliveryQueuePage />) },
      { path: "/staff/payment-tickets", element: guard(["payticket.handle"], <PaymentTicketsPage />) },
      { path: "/staff", element: guard(["booking.review", "job.view.pool"], <StaffHomePage />) },
      { path: "/staff/bookings", element: guard(STAFF_BOOKINGS, <BookingQueuePage />) },
      { path: "/staff/bookings/:id", element: guard(STAFF_BOOKINGS, <StaffBookingDetailPage />) },
      { path: "/staff/transactions", element: guard(STAFF_TRANSACTIONS, <TransactionsPage />) },
      { path: "/staff/transactions/:id", element: guard(STAFF_TRANSACTIONS, <TransactionDetailPage />) },
      { path: "/staff/catalog", element: guard(["service.manage"], <CatalogManagePage />) },
      { path: "/staff/employee-requests", element: guard(["employee.request"], <RequestEmployeePage />) },
      { path: "/admin/accounts", element: guard(["account.manage"], <AccountsPage />) },
      {
        path: "/admin/employee-requests",
        element: guard(["employee.request.process"], <EmployeeRequestsPage />),
      },
      { path: "/admin/roles", element: guard(["role.manage"], <RolesPage />) },
      { path: "/admin/settings", element: guard(["config.manage"], <SettingsPage />) },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
