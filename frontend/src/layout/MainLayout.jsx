import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { confirm, notify } from "../core/toast";
import { useAuth } from "../contexts/useAuth";
import {
  BookOpen,
  CalendarCheck,
  House,
  LogOut,
  PanelLeft,
  Quote,
  Settings,
  Trophy,
  Users,
  Wallet,
} from "lucide-react";

const SIDEBAR_COLLAPSED_KEY = "mylife_sidebar_collapsed";

const navItems = [
  { to: "/home", label: "Home", icon: House },
  { to: "/quotes", label: "Quotes", icon: Quote },
  { to: "/day-management", label: "Gestão do Dia", icon: CalendarCheck },
  { to: "/finances", label: "Finanças", icon: Wallet },
  { to: "/reading-list", label: "Leituras", icon: BookOpen },
  { to: "/dreams", label: "Metas e Conquistas", icon: Trophy },
  { to: "/preferences", label: "Preferências", icon: Settings },
  { to: "/users", label: "Users", icon: Users, adminOnly: true },
];

export default function MainLayout() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true",
  );

  function toggleCollapsed() {
    setCollapsed((prev) => {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(!prev));
      return !prev;
    });
  }

  // Collapsing only applies on desktop; the mobile drawer always shows labels.
  const hideWhenCollapsed = collapsed ? "md:hidden" : "";

  function handleLogout() {
    confirm({
      message: "Tem certeza que deseja sair da sua conta?",
      confirmText: "Sair",
      cancelText: "Cancelar",
      variant: "danger",

      onConfirm: () => {
        logout();
        notify.success("Logout realizado com sucesso");
        navigate("/login", { replace: true });
      },
    });
  }

  const navClass = ({ isActive }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 ${
      collapsed ? "md:justify-center md:px-0" : ""
    } ${
      isActive
        ? "bg-white/10 text-blue-300 font-semibold"
        : "hover:bg-white/5 hover:text-blue-300"
    }`;

  function handleMobileNavClick() {
    setMobileMenuOpen(false);
  }

  return (
    <div className="flex min-h-screen bg-[var(--app-bg)] text-[var(--app-text)]">
      <button
        type="button"
        onClick={() => setMobileMenuOpen(true)}
        className="fixed left-4 top-4 z-40 rounded-lg bg-[var(--panel-bg)] px-3 py-2 text-sm font-semibold text-[var(--panel-text)] shadow-lg md:hidden"
      >
        Menu
      </button>

      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Fechar menu"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/50 md:hidden"
        />
      )}

      <aside
        className={`
          fixed inset-y-0 left-0 z-40 w-[17rem] max-w-[84vw]
          bg-[var(--panel-bg)] text-[var(--panel-text)] p-4 shadow-2xl
          transition-[transform,width] duration-200 md:sticky md:top-0 md:h-screen md:z-auto md:max-w-none md:translate-x-0 md:shadow-none md:overflow-y-auto
          ${collapsed ? "md:w-16 md:px-2" : "md:w-64"}
          ${mobileMenuOpen ? "translate-x-0" : "-translate-x-full"}
        `}
      >
        <div
          className={`mb-6 flex items-center justify-between gap-2 ${
            collapsed ? "md:justify-center" : ""
          }`}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
              aria-expanded={!collapsed}
              title={collapsed ? "Expandir menu" : "Recolher menu"}
              className="hidden rounded-lg p-2 hover:bg-white/10 md:inline-flex"
            >
              <PanelLeft size={20} />
            </button>
            <NavLink
              to="/home"
              className={`text-xl font-bold ${hideWhenCollapsed}`}
              onClick={handleMobileNavClick}
            >
              MyLife
            </NavLink>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md px-2 py-1 text-sm text-[var(--panel-text)]/80 hover:bg-white/10 md:hidden"
          >
            Fechar
          </button>
        </div>

        <nav className="flex flex-col gap-2">
          {navItems
            .filter((item) => !item.adminOnly || user?.role === "admin")
            .map(({ to, label, icon }) => {
              const Icon = icon;
              return (
                <NavLink
                  key={to}
                  to={to}
                  className={navClass}
                  onClick={handleMobileNavClick}
                  title={collapsed ? label : undefined}
                  aria-label={label}
                >
                  <Icon size={20} className="shrink-0" />
                  <span className={hideWhenCollapsed}>{label}</span>
                </NavLink>
              );
            })}
        </nav>

        <div className="mt-6 border-t border-white/10 pt-4">
          <div
            className={`mb-4 rounded bg-[var(--panel-subtle-bg)] p-3 text-sm ${hideWhenCollapsed}`}
          >
            Logado como: <span className="font-semibold">{user?.username}</span>
          </div>

          <button
            onClick={handleLogout}
            title={collapsed ? "Sair" : undefined}
            aria-label="Sair"
            className="flex w-full items-center justify-center gap-2 rounded bg-red-600 py-2 transition hover:bg-red-700"
          >
            <LogOut size={18} className={collapsed ? "" : "md:hidden"} />
            <span className={hideWhenCollapsed}>Sair</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 bg-[var(--content-bg)] overflow-auto">
        <div className="min-h-screen px-4 pb-6 pt-20 md:p-6">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
