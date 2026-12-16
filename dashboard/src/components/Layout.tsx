import { Suspense, useState, type ComponentType, type SVGProps } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import type { Role } from "../api/types";
import { useAuth } from "../auth/auth";
import { hasRole, roleLabel } from "../lib/labels";
import { useRealtime, type ConnectionState } from "../realtime/realtime";
import { useTheme } from "../theme/theme";
import { Spinner } from "./ui";
import { AlertIcon, GaugeIcon, MenuIcon, MoonIcon, PlayIcon, RulesIcon, ShieldIcon, SunIcon, UsersIcon } from "./icons";

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  role: Role;
  end?: boolean;
}

const navItems: NavItem[] = [
  { to: "/", label: "Vue d'ensemble", icon: GaugeIcon, role: "reader", end: true },
  { to: "/incidents", label: "Incidents", icon: AlertIcon, role: "reader" },
  { to: "/rules", label: "Règles", icon: RulesIcon, role: "analyst" },
  { to: "/simulator", label: "Simulateur", icon: PlayIcon, role: "analyst" },
  { to: "/admin", label: "Administration", icon: UsersIcon, role: "admin" },
];

const connectionText: Record<ConnectionState, string> = { live: "En direct", connecting: "Connexion…", offline: "Hors ligne" };
const connectionDot: Record<ConnectionState, string> = { live: "bg-emerald-500", connecting: "bg-amber-400", offline: "bg-red-500" };

export function ConnectionBadge({ state }: { state: ConnectionState }) {
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full border border-line px-2.5 py-1 text-xs font-medium whitespace-nowrap"
      role="status"
      aria-live="polite"
      title={connectionText[state]}
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${connectionDot[state]} ${state === "live" ? "animate-pulse" : ""}`} />
      <span className="max-sm:sr-only">{connectionText[state]}</span>
    </span>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const { state } = useRealtime();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const items = navItems.filter((item) => hasRole(user?.role, item.role));

  const nav = (
    <ul className="flex flex-col gap-1">
      {items.map(({ to, label, icon: Icon, end }) => (
        <li key={to}>
          <NavLink
            to={to}
            end={end}
            onClick={() => setMenuOpen(false)}
            className={({ isActive }) =>
              `flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                isActive ? "bg-accent text-accent-ink" : "text-ink hover:bg-panel-2"
              }`
            }
          >
            <Icon />
            {label}
          </NavLink>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-panel focus:p-2">
        Aller au contenu
      </a>
      <aside className="hidden border-r border-line bg-panel lg:flex lg:flex-col">
        <div className="flex items-center gap-2 px-5 py-5 text-lg font-semibold">
          <ShieldIcon className="text-accent" width={24} height={24} />
          Sentinelle
        </div>
        <nav aria-label="Navigation principale" className="px-3">
          {nav}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-panel/95 px-3 py-2 backdrop-blur sm:px-6">
          <button
            type="button"
            className="btn-secondary px-2 lg:hidden"
            aria-expanded={menuOpen}
            aria-controls="menu-mobile"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <MenuIcon />
            <span className="sr-only">Menu</span>
          </button>
          <span className="flex items-center gap-2 font-semibold lg:hidden">
            <ShieldIcon className="text-accent" />
            <span className="max-[400px]:sr-only">Sentinelle</span>
          </span>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <ConnectionBadge state={state} />
            <button type="button" className="btn-secondary px-2" onClick={toggle} aria-label={theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre"}>
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </button>
            {user && (
              <span className="hidden text-right text-xs leading-tight sm:block">
                <span className="block font-medium">{user.displayName}</span>
                <span className="text-muted">{roleLabel[user.role]}</span>
              </span>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={async () => {
                await logout();
                await navigate("/login");
              }}
            >
              Déconnexion
            </button>
          </div>
        </header>
        {menuOpen && (
          <nav id="menu-mobile" aria-label="Navigation principale" className="border-b border-line bg-panel p-3 lg:hidden">
            {nav}
          </nav>
        )}
        <main id="contenu" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-3 py-6 sm:px-6">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
