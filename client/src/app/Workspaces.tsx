import { Link, useLocation, useNavigate } from "react-router"
import { useEffect, useRef } from "react"
import {
  ChevronDown,
  House,
  UsersRound,
  Building2,
  MessagesSquare,
  CalendarDays,
  Wallet,
  Settings2,
  HardHat,
  ShieldCheck,
} from "lucide-react"
import { useAuth } from "./auth"
import { modules } from "./modules"
import "./workspace.css"

const groups = [
  {
    title: "Dashboard",
    icon: House,
    tabs: [
      ["/", "Overview"],
      ["/management", "Performance"],
      ["/reports", "Reports"],
    ],
  },
  {
    title: "Leads",
    icon: UsersRound,
    tabs: [
      ["/leads", "Enquiries"],
      ["/followups", "Follow-ups"],
      ["/opportunities", "Opportunities"],
      ["/pipeline", "Pipeline"],
      ["/sales", "Sales desk"],
      ["/contacts", "Contacts"],
      ["/accounts", "Accounts"],
      ["/meta-acquisition", "Campaigns"],
    ],
  },
  {
    title: "Properties",
    icon: Building2,
    tabs: [
      ["/inventory", "Projects"],
      ["/properties", "Property register"],
      ["/developers", "Developers"],
    ],
  },
  {
    title: "Activities",
    icon: CalendarDays,
    tabs: [
      ["/calendar", "Calendar"],
      ["/tasks", "Tasks"],
      ["/meetings", "Meetings"],
      ["/calls", "Calls"],
    ],
  },
  {
    title: "Messages",
    icon: MessagesSquare,
    tabs: [
      ["/conversations", "Inbox"],
      ["/emails", "Email"],
      ["/email-templates", "Templates"],
    ],
  },
  { title: "Estate operations", icon: HardHat, tabs: [["/estate", "Operations"]] },
  {
    title: "Finance",
    icon: Wallet,
    tabs: [
      ["/invoices", "Invoices"],
      ["/payments", "Payments"],
      ["/documents", "Documents"],
      ["/billing", "Billing"],
    ],
  },
  {
    title: "Team & access",
    icon: ShieldCheck,
    tabs: [
      ["/roles", "Permissions"],
      ["/roles?view=members", "Members"],
      ["/users", "User accounts"],
      ["/roles?view=legacy", "Legacy roles"],
    ],
  },
  {
    title: "Settings",
    icon: Settings2,
    tabs: [
      ["/settings", "General"],
      ["/integrations", "Integrations"],
      ["/custom-fields", "Custom fields"],
      ["/validation", "Validation"],
      ["/table-fields", "Tables"],
      ["/modules", "Modules"],
      ["/images", "Images"],
    ],
  },
]
function useWorkspaces() {
  const { user } = useAuth(),
    { pathname: path, search } = useLocation()
  const mode = new URLSearchParams(search).get("view")
  const pathname =
    path === "/roles" && (mode === "members" || mode === "legacy") ? path + "?view=" + mode : path
  const admin = ["platform_owner", "organization_owner", "organization_admin"].includes(user?.role || "")
  const items = groups
    .map((g) => ({
      ...g,
      tabs: g.tabs.filter(([url]) => admin || !modules.find((m) => m.path === url.split("?")[0])?.adminOnly),
    }))
    .filter((g) => g.tabs.length)
  return { items, active: items.find((g) => g.tabs.some(([url]) => url === pathname)), pathname }
}
export function WorkspaceRail({ collapsed, close }: { collapsed?: boolean; close?: () => void }) {
  const { items, active } = useWorkspaces()
  return (
    <nav aria-label="Primary navigation" className="workspace-nav">
      {items.map((g) => (
        <Link
          key={g.title}
          aria-label={g.title}
          title={collapsed ? g.title : undefined}
          aria-current={g === active ? "page" : undefined}
          onClick={close}
          to={g.tabs[0][0]}
        >
          <g.icon size={17} />
          {!collapsed && <span>{g.title}</span>}
        </Link>
      ))}
    </nav>
  )
}
export function WorkspaceTabs() {
  const { active, pathname } = useWorkspaces()
  const ref = useRef<HTMLElement>(null)
  const navigate = useNavigate()
  const { search } = useLocation()
  useEffect(() => {
    const nav = ref.current
    if (!nav) return
    function fitTabs() {
      if (!nav || !nav.clientWidth) return
      const links: HTMLAnchorElement[] = Array.from(nav.querySelectorAll<HTMLAnchorElement>("a"))
      const more = nav.querySelector<HTMLElement>(".extra-tabs")!
      links.forEach((link) => (link.hidden = false))
      more.hidden = true
      if (nav.scrollWidth <= nav.clientWidth) return
      more.hidden = false
      for (const link of links.reverse()) {
        if (nav.scrollWidth <= nav.clientWidth) break
        if (!link.hasAttribute("aria-current")) link.hidden = true
      }
    }
    const observer = new ResizeObserver(fitTabs)
    observer.observe(nav)
    fitTabs()
    return () => observer.disconnect()
  }, [pathname, search])
  if (
    !active ||
    active.tabs.length < 2 ||
    (pathname === "/inventory" && new URLSearchParams(search).has("project"))
  )
    return null
  return (
    <nav className="workspace-tabs" ref={ref} aria-label={active.title + " tabs"}>
      {active.tabs.map(([url, label]) => (
        <Link key={url} aria-current={pathname === url ? "page" : undefined} to={url}>
          {label}
        </Link>
      ))}
      <label className="extra-tabs" hidden>
        More <ChevronDown size={14} />
        <select aria-label="All workspace tabs" value={pathname} onChange={(e) => navigate(e.target.value)}>
          {active.tabs.map(([url, title]) => (
            <option key={url} value={url}>
              {title}
            </option>
          ))}
        </select>
      </label>
    </nav>
  )
}
export function Crumbs() {
  const { active, pathname } = useWorkspaces()
  const navigate = useNavigate()
  const label = active?.tabs.find(([url]) => url === pathname)?.[1]
  return (
    <>
      {active && (
        <span className="hidden lg:inline text-muted-foreground font-normal">{active.title}　/</span>
      )}
      <span className="truncate">{pathname === "/" ? "Dashboard" : label}</span>
      {active && active.tabs.length > 1 && (
        <span className="mobile-tabs">
          <ChevronDown size={16} />
          <select
            aria-label={active.title + " tabs"}
            value={pathname}
            onChange={(e) => navigate(e.target.value)}
          >
            {active.tabs.map(([url, title]) => (
              <option key={url} value={url}>
                {title}
              </option>
            ))}
          </select>
        </span>
      )}
    </>
  )
}
