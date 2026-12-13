import type { ReactNode } from "react";
import { createBrowserRouter } from "react-router";
import { RequireAuth } from "./auth/RequireAuth.tsx";
import { Layout } from "./components/Layout.tsx";
import { PAGE_ACCESS, type GuardedPath } from "./lib/page-access.ts";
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

// Every page renders inside the shared layout. Guarded pages take their permissions from `lib/page-access.ts`.
function guarded(path: GuardedPath, page: ReactNode) {
  return { path, element: <RequireAuth anyOf={PAGE_ACCESS[path]}>{page}</RequireAuth> };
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
      guarded("/profile", <ProfilePage />),
      guarded("/account", <MyBookingsPage />),
      guarded("/bookings/new", <BookingFormPage />),
      guarded("/bookings/:id", <BookingDetailPage />),
      guarded("/invoices/:id", <InvoicePage />),
      guarded("/payments/result", <PaymentResultPage />),
      guarded("/payments/fake-checkout", <FakeCheckoutPage />),
      guarded("/staff/jobs", <JobPoolPage />),
      guarded("/staff/jobs/mine", <MyJobsPage />),
      guarded("/staff/jobs/:id", <JobDetailPage />),
      guarded("/support", <MySupportPage />),
      guarded("/support/:id", <SupportTicketPage />),
      guarded("/staff/support", <StaffSupportPage />),
      guarded("/staff/dashboard", <DashboardPage />),
      guarded("/staff/feedback", <FeedbackPage />),
      guarded("/staff/audit", <AuditLogPage />),
      guarded("/staff/cancellations", <CancellationsPage />),
      guarded("/staff/refunds", <RefundsPage />),
      guarded("/staff/deliveries", <DeliveryQueuePage />),
      guarded("/staff/payment-tickets", <PaymentTicketsPage />),
      guarded("/staff", <StaffHomePage />),
      guarded("/staff/bookings", <BookingQueuePage />),
      guarded("/staff/bookings/:id", <StaffBookingDetailPage />),
      guarded("/staff/transactions", <TransactionsPage />),
      guarded("/staff/transactions/:id", <TransactionDetailPage />),
      guarded("/staff/catalog", <CatalogManagePage />),
      guarded("/staff/employee-requests", <RequestEmployeePage />),
      guarded("/admin/accounts", <AccountsPage />),
      guarded("/admin/employee-requests", <EmployeeRequestsPage />),
      guarded("/admin/roles", <RolesPage />),
      guarded("/admin/settings", <SettingsPage />),
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
