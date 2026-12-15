import { Link, NavLink as RouterNavLink, Outlet, useNavigate } from "react-router";
import { useAuth } from "../auth/useAuth.ts";
import { MountainMark } from "./Alpenglow.tsx";
import { NAV_LINKS } from "./nav-links.ts";
import { NotificationBell } from "./NotificationBell.tsx";
import { buttonClass } from "./ui.tsx";

// The shared page frame: a frosted header with the business name and the account controls, the menu for the
// logged-in account on its own row so a long staff menu wraps cleanly, then the page and a quiet footer.
export function Layout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="z-20 sm:sticky sm:top-0 border-b border-white/70 bg-white/75 shadow-[0_1px_0_rgb(28_34_48/0.04)] backdrop-blur-md">
        <nav className="mx-auto max-w-6xl px-4">
          <div className="flex flex-wrap items-center justify-between gap-4 py-5">
            <Brand />
            <AccountMenu />
          </div>
          <MenuLinks />
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-3">
      <MountainMark className="size-11" />
      <span className="font-display text-2xl font-semibold tracking-tight text-snow-900 sm:text-3xl">
        Someone Photography
      </span>
    </Link>
  );
}

function MenuLinks() {
  const { can } = useAuth();
  const links = NAV_LINKS.filter((link) => link.anyOf.some(can));
  return (
    <div className="-mx-1 flex flex-wrap gap-1 pb-3 text-sm">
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
      <div className="flex items-center gap-2 text-sm">
        <Link to="/login" className="rounded-full px-4 py-2 font-medium text-snow-700 hover:bg-snow-100">
          Log in
        </Link>
        <Link to="/register" className={buttonClass("primary", "px-4 py-2")}>
          Register
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-4 text-sm">
      <NotificationBell />
      <Link to="/profile" className="font-medium text-snow-700 hover:text-glacier-700">
        {me.user.fullName ?? me.user.email}
      </Link>
      <button
        className="rounded-full border border-snow-300 px-3.5 py-1.5 font-medium text-snow-700 transition hover:border-snow-400 hover:bg-white"
        onClick={async () => {
          // Leave the page first: a guarded page that sees the session end would send the browser to the login
          // page with itself as the place to come back to.
          navigate("/");
          await logOut();
        }}
      >
        Log out
      </button>
    </div>
  );
}

function linkClass({ isActive }: { isActive: boolean }): string {
  const base = "rounded-full px-3.5 py-1.5 font-medium transition";
  return isActive
    ? `${base} bg-glacier-800 text-white shadow-sm`
    : `${base} text-snow-600 hover:bg-white hover:text-snow-900`;
}

function Footer() {
  return (
    <footer className="mt-12 border-t border-snow-200/80 bg-white/60">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-snow-500">
        <span className="flex items-center gap-2">
          <MountainMark className="size-5" />
          Someone Photography Information Management System
        </span>
        <span>Times shown in Philippine time</span>
      </div>
    </footer>
  );
}
