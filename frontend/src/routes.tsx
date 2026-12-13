import type { ReactNode } from "react";
import { createBrowserRouter } from "react-router";
import { RequireAuth } from "./auth/RequireAuth.tsx";
import { Layout } from "./components/Layout.tsx";
import { ProfilePage } from "./pages/account/ProfilePage.tsx";
import { AccountsPage } from "./pages/admin/AccountsPage.tsx";
import { EmployeeRequestsPage } from "./pages/admin/EmployeeRequestsPage.tsx";
import { RolesPage } from "./pages/admin/RolesPage.tsx";
import { SettingsPage } from "./pages/admin/SettingsPage.tsx";
import { CustomerHomePage } from "./pages/customer/CustomerHomePage.tsx";
import { CatalogPage } from "./pages/public/CatalogPage.tsx";
import { ForgotPasswordPage } from "./pages/public/ForgotPasswordPage.tsx";
import { HomePage } from "./pages/public/HomePage.tsx";
import { LoginPage } from "./pages/public/LoginPage.tsx";
import { NotFoundPage } from "./pages/public/NotFoundPage.tsx";
import { RegisterPage } from "./pages/public/RegisterPage.tsx";
import { ResetPasswordPage } from "./pages/public/ResetPasswordPage.tsx";
import { ServiceDetailPage } from "./pages/public/ServiceDetailPage.tsx";
import { VerifyEmailPage } from "./pages/public/VerifyEmailPage.tsx";
import { CatalogManagePage } from "./pages/staff/CatalogManagePage.tsx";
import { RequestEmployeePage } from "./pages/staff/RequestEmployeePage.tsx";
import { StaffHomePage } from "./pages/staff/StaffHomePage.tsx";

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
      { path: "/account", element: guard(["booking.view.own"], <CustomerHomePage />) },
      { path: "/staff", element: guard(["booking.review", "job.view.pool"], <StaffHomePage />) },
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
