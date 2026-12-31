import { NavLink, Outlet } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  Building2,
  Menu,
  X,
  LogOut,
  ScrollText,
  MapPin,
  UserRound,
  CalendarDays,
  MessageCircle,
  Settings2,
} from "lucide-react";
import { useAuth } from "../hooks/AuthContext";
import { useEffect, useState } from "react";
import { getUnreadMessageCount } from "../services/messageService";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/users", label: "User Management", icon: Users, roles: ["ADMIN"] },
  { to: "/clients", label: "Client Management", icon: Building2, roles: ["ADMIN"] },
  { to: "/employees", label: "Employees", icon: UserRound, roles: ["ADMIN"] },
  { to: "/zones", label: "Zone Management", icon: MapPin, roles: ["ADMIN", "MANAGER", "SUPERVISOR"] },
  {
  to: "/configuration",
  label: "Configuration",
  icon: Settings2,
  roles: ["ADMIN"],
},
  { to: "/messages", label: "Messages", icon: MessageCircle, roles: ["ADMIN", "MANAGER", "SUPERVISOR"] },
  { to: "/attendance", label: "Attendance", icon: CalendarDays, roles: ["ADMIN", "MANAGER", "SUPERVISOR"] },
  { to: "/audit", label: "Audit Log", icon: ScrollText, roles: ["ADMIN"] },
];

export default function AppLayout() {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(true);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const { user, logout } = useAuth();
  const items = NAV.filter((i) => !i.roles || i.roles.includes(user.role));
  const userInitials = (user.full_name || "User")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  useEffect(() => {
    if (!user || !["ADMIN", "MANAGER", "SUPERVISOR"].includes(user.role)) return undefined;
    let active = true;
    const refresh = () => getUnreadMessageCount()
      .then((result) => { if (active) setUnreadMessages(result.total_unread || 0); })
      .catch(() => {});
    refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user]);
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 flex h-16 w-full items-center justify-between border-b border-slate-200 bg-white px-3 text-slate-900 sm:px-4">
        <span className="text-xs font-bold tracking-[0.08em] sm:text-sm">NATIONAL SECURITY SERVICE</span>
        <button
          onClick={() => setOpen(!open)}
          aria-label="Toggle navigation"
          aria-expanded={open}
          aria-controls="primary-navigation"
          className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 md:hidden"
        >
          {open ? <X /> : <Menu />}
        </button>
      </header>
      <div className="md:flex">
      <aside
        className={`${open ? "flex" : "hidden"} ${collapsed ? "md:w-20" : "md:w-64"} md:sticky md:top-16 md:flex md:h-[calc(100vh-4rem)] md:overflow-y-auto min-h-screen shrink-0 flex-col bg-navy-900 text-slate-200 transition-[width] duration-200 ease-out`}
        aria-label="Primary"
      >
        <div className={`flex shrink-0 items-center ${collapsed ? "justify-center px-2" : "justify-between px-5"} py-5`}>
          <span className={`text-lg font-semibold text-white ${collapsed ? "md:hidden" : ""}`}>Manpower Portal</span>
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!collapsed}
            aria-controls="primary-navigation"
            title={collapsed ? "Expand navigation" : "Collapse navigation"}
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-200 hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 md:inline-flex"
          >
            <Menu size={19} aria-hidden />
          </button>
        </div>
        <nav id="primary-navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3">
          {items.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setOpen(false)}
              title={collapsed ? label : undefined}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-lg py-2 text-sm ${collapsed ? "md:justify-center md:gap-0 md:px-2" : "px-3"} ${
                  isActive ? "bg-blue-600 text-white" : "hover:bg-navy-800"
                }`
              }
            >
              <Icon size={18} aria-hidden /> <span className={`min-w-0 flex-1 ${collapsed ? "md:sr-only" : ""}`}>{label}</span>
              {to === "/messages" && unreadMessages > 0 && <span aria-label={`${unreadMessages} unread messages`} className={`min-w-5 rounded-full bg-rose-500 px-1.5 py-0.5 text-center text-[10px] font-bold leading-none text-white ${collapsed ? "md:absolute md:-right-1 md:-top-1" : ""}`}>{unreadMessages > 99 ? "99+" : unreadMessages}</span>}
            </NavLink>
          ))}
        </nav>
        <div className={`mt-auto shrink-0 border-t border-white/10 text-sm ${collapsed ? "px-2 py-3 md:px-2" : "px-5 py-4"}`}>
          {collapsed && <div title={`${user.full_name} · ${user.employee_id} · ${user.role}`} aria-label={`${user.full_name}, ${user.employee_id}, ${user.role}`} className="mx-auto mb-2 grid size-9 place-items-center rounded-full bg-blue-600 text-xs font-semibold text-white md:grid">{userInitials}</div>}
          <div className={collapsed ? "md:sr-only" : ""}>
            <p className="font-medium text-white">{user.full_name}</p>
            <p className="text-slate-400">{user.employee_id} · {user.role}</p>
          </div>
          <button
            onClick={logout}
            aria-label={collapsed ? "Sign out" : undefined}
            title={collapsed ? `Sign out (${user.full_name})` : undefined}
            className={`mt-3 flex items-center gap-2 text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${collapsed ? "md:mx-auto md:mt-2 md:h-9 md:w-9 md:justify-center md:rounded-lg" : ""}`}
          >
            <LogOut size={16} aria-hidden /> <span className={collapsed ? "md:sr-only" : ""}>Sign out</span>
          </button>
        </div>
      </aside>
      <div className="flex-1 min-w-0">
        <main className="p-4 md:p-8">
          <Outlet />
        </main>
      </div>
      </div>
    </div>
  );
}
