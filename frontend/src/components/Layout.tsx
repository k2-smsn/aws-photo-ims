import { Link, NavLink as RouterNavLink, Outlet, useNavigate } from "react-router";
import { useAuth } from "../auth/useAuth.ts";
import { NAV_LINKS } from "./nav-links.ts";
import { NotificationBell } from "./NotificationBell.tsx";

// The shared page frame: a header with the business name, the menu for the logged-in account, then the page.
export function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-gray-200 bg-white">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/" className="text-lg font-semibold">
            Photography Studio
          </Link>
          <MenuLinks />
          <AccountMenu />
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-gray-200 bg-white py-4 text-center text-sm text-gray-500">
        Photography Service Information Management System
      </footer>
    </div>
  );
}

function MenuLinks() {
  const { can } = useAuth();
  const links = NAV_LINKS.filter((link) => link.anyOf.some(can));
  return (
    <div className="flex flex-wrap gap-4 text-sm">
      <RouterNavLink to="/services" className={linkClass}>
        Services
      </RouterNavLink>
      {links.map((link) => (
        <RouterNavLink key={link.to} to={link.to} end className={linkClass}>
          {link.label}
        </RouterNavLink>
      ))}
    </div>
  );
}

function AccountMenu() {
  const { me, logOut } = useAuth();
  const navigate = useNavigate();
  if (me === undefined) return null;
  if (me === null) {
    return (
      <div className="flex gap-3 text-sm">
        <Link to="/login" className="text-blue-700 underline">
          Log in
        </Link>
        <Link to="/register" className="text-blue-700 underline">
          Register
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 text-sm">
      <NotificationBell />
      <Link to="/profile" className="text-gray-700 underline">
        {me.user.fullName ?? me.user.email}
      </Link>
      <button
        className="text-blue-700 underline"
        onClick={async () => {
          await logOut();
          navigate("/");
        }}
      >
        Log out
      </button>
    </div>
  );
}

function linkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? "font-semibold text-blue-700" : "text-gray-700 hover:text-blue-700";
}
