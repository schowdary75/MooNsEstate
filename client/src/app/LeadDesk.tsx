import { PageTabs } from "./PageTabs"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { FilterMenu, type FilterValue } from "@/components/ui/filter-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  List,
  Columns3,
  SlidersHorizontal,
  Workflow,
  LayoutTemplate,
  ArrowRight,
  ChevronRight,
  CalendarDays,
  Ellipsis,
  CircleCheck,
  Clock3,
} from "lucide-react"
import { useState, useEffect, useMemo } from "react"
import { Link, useSearchParams } from "react-router"
import {
  Users,
  Timer,
  TrendingUp,
  CalendarClock,
  Download,
  Plus,
  Search,
  Phone,
  Mail,
  MessageCircle,
  ArrowUpRight,
} from "lucide-react"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { toast } from "sonner"
import { useAuth } from "./auth"
import { LeadConversationDialog } from "./LeadConversationDialog"
import { Campaigns, NewLead, RequirementFields, SocialFields, handles, reqs } from "./Enquiry"
import {
  useAction,
  useData,
  Field,
  stages,
  tone,
  values,
  stamp,
  money,
  score,
  options,
  age,
  missed,
  contacted,
  closed,
} from "./desk"

type Row = Record<string, any>
const initials = (name: string) =>
  String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase()
function Person({ name, large = false }: { name: string; large?: boolean }) {
  const colors = ["#7350bd", "#076e6a", "#ad4e20", "#305ac0", "#aa3863"]
  const hash = Array.from(name || "?").reduce((s, c) => s + c.charCodeAt(0), 0)
  const color = colors[hash % colors.length]
  return (
    <span className={"monogram" + (large ? " big" : "")} style={{ color, background: color + "17" }}>
      {initials(name)}
    </span>
  )
}
const status = (l: Row) => l.leadStatus || "New"
const date = (f: Row) => Date.parse(f.followUpDate)
const surname = (m: Row) => [m.user.firstName, m.user.lastName].filter(Boolean).join(" ") || m.user.username
const chip = (name: string) => (
  <span className="tag" style={tone(name)}>
    {name}
  </span>
)
function download(rows: Row[]) {
  const header = ["Name", "Email", "Phone", "Source", "Campaign", "Stage", "Budget", "Created"]
  const lines = [
    header,
    ...rows.map((l) => [
      l.leadName,
      l.leadEmail,
      l.leadPhoneNumber,
      l.leadSource,
      l.requirements?.campaign,
      status(l),
      l.requirements?.budget,
      l.createdDate,
    ]),
  ]
  const csv = lines
    .map((r) =>
      r
        .map(
          (v) =>
            '"' +
            String(v ?? "")
              .replace(/^\s*[=+\-@\t\r]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n")
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }))
  a.download = "leads.csv"
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function LeadDesk({ classic }: { classic: () => void }) {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const [id, selectId] = useState(params.get("leadId") || "")
  const pick = (key: string) => {
    selectId(key)
    if (window.matchMedia("(max-width:1170px)").matches)
      requestAnimationFrame(() => document.querySelector(".leads-hub .rail")?.scrollIntoView({ block: "start" }))
  }
  const [mode, view] = useState("List"),
    [modal, show] = useState(""),
    [query, search] = useState(""),
    [stage, setStage] = useState(""),
    [queue, setQueue] = useState(""),
    [day, setDay] = useState(-1)
  const [checked, check] = useState<string[]>([])
  const [filters, refine] = useState<FilterValue>({})
  const filterCount = Object.values(filters).flat().length
  const [limit, more] = useState(50)
  const [tab, setTab] = useState<any>(null)
  const { data, error } = useData("lead-desk")
  const { data: members = [] } = useData("memberships")
  const { data: tasks = [] } = useData("followups")
  const { run, pending } = useAction()
  const leads: Row[] = data?.leads || []
  const next = useMemo(() => {
    const by = new Map<string, Row>()
    for (const f of tasks) if (["pending", "overdue"].includes(f.status) && !by.has(f.leadId)) by.set(f.leadId, f)
    return by
  }, [tasks])
  const owner = (l: Row) => {
    const m = members.find((x: Row) => x.userId === l.assignedTo)
    return m ? surname(m) : "Unassigned"
  }
  const overdue = (l: Row) => !closed(l) && date(next.get(l.id) || {}) < Date.now()
  const manager = [
    "organization_admin",
    "organization_owner",
    "platform_owner",
    "sales_manager",
    "marketing_manager",
  ].includes(user?.role || "")
  const days = useMemo(() => new Map(leads.map((l) => [l.id, age(l, data.timezone)])), [data])
  const dormant = (l: Row) => !closed(l) && Date.parse(l.updatedDate) < Date.now() - 30 * 86400000
  const tests: Record<string, (l: Row) => boolean> = {
    "All queues": () => true,
    "My leads": (l) => l.assignedTo === user?.id,
    Unassigned: (l) => !l.assignedTo,
    "SLA breached": missed,
    Overdue: overdue,
    "Reactivate · 30d": dormant,
    Assigned: (l) => !!l.assignedTo,
    Reached: contacted,
  }
  const groups = ["Source", "Owner", "Priority", "Campaign"].map((label) => {
    const value = (l: Row) =>
      label === "Source"
        ? l.leadSource
        : label === "Owner"
          ? owner(l)
          : label === "Campaign"
            ? l.requirements?.campaign
            : l.priority
    const read = (l: Row) => String(value(l) || "Unspecified")
    return {
      id: label,
      label,
      read,
      options: [...new Set(leads.map(read))].sort().map((id) => ({ id, label: id })),
    }
  })
  const base = leads.filter(
    (l) =>
      groups.every((g) => !filters[g.id]?.length || filters[g.id].includes(g.read(l))) &&
      (!query ||
        [
          l.leadName,
          l.leadEmail,
          l.leadPhoneNumber,
          l.phoneE164,
          l.leadSource,
          l.requirements?.campaign,
          l.requirements?.project,
          l.requirements?.location,
          owner(l),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())),
  )
  const range = base.filter((l) => day < 0 || days.get(l.id) === day)
  const rows = range.filter((l) => (!stage || status(l) === stage) && (!queue || tests[queue](l)))
  const selected = rows.find((l) => l.id === id) || rows[0]
  const stageList = Array.from(new Set([...stages, ...leads.map(status)]))
  const reset = () => {
    setDay(-1)
    setQueue("")
    setStage("")
    search("")
    refine({})
    more(50)
  }
  const open = (key: string) => {
    reset()
    pick(key)
    show("")
  }
  useEffect(() => {
    if (params.get("queue") === "late") {
      reset()
      setQueue("SLA breached")
    }
  }, [params])
  useEffect(() => {
    if (params.get("leadId") && leads.length) {
      open(params.get("leadId")!)
      const channel = params.get("channel")
      if (channel && ["email", "calls", "whatsapp"].includes(channel)) setTab(channel)
      setParams({}, { replace: true })
    }
  }, [params, data])
  const move = (leadId: string, leadStatus: string) =>
    run("leads/" + leadId, { leadStatus }, "Stage updated", "patch")
  const choose = (n: number, t = "", q = "") => {
    setDay(n)
    setStage(t)
    setQueue(q)
  }

  const converted = base.filter((l) => status(l) === "Converted").length
  const stale = base.filter(missed).length
  const cards = [
    ["New today", base.filter((l) => days.get(l.id) === 0).length, Users, "Contacted", () => choose(0)],
    ["Past SLA", stale, Timer, "Closed Lost", () => choose(-1, "", "SLA breached")],
    [
      "Conversion",
      Math.round((converted * 100) / (base.length || 1)) + "%",
      TrendingUp,
      "Converted",
      () => choose(-1, "Converted"),
    ],
    ["Overdue", base.filter(overdue).length, CalendarClock, "Attempting Contact", () => choose(-1, "", "Overdue")],
  ] as const
  if (error) return <p>Could not load the lead desk. Refresh to retry.</p>
  return (
    <div className="estate stack leads-hub">
      <header className="bar page-line">
        <div className="actions">
          <h2>Leads</h2>
          <span className="count">{leads.length}</span>
        </div>
        <PageTabs />
        <div className="actions">
          <Popover>
            <PopoverTrigger asChild>
              <button className="act" aria-label="More lead actions">
                <Ellipsis size={18} />
              </button>
            </PopoverTrigger>
            <PopoverContent className="estate stack w-52" align="end">
              <button
                className="act"
                onClick={() => {
                  setParams({})
                  classic()
                }}
              >
                <LayoutTemplate size={16} />
                Classic view
              </button>
              <button className="act" onClick={() => download(rows)}>
                <Download size={16} />
                Export CSV
              </button>
              <Link to="/followups" className="act">
                <CalendarDays size={16} />
                Follow-ups
              </Link>
            </PopoverContent>
          </Popover>
          {manager && (
            <button className="act" aria-label="Capture & routing" onClick={() => show("Capture & routing")}>
              <Workflow size={16} />
              <span className="hidden sm:inline">Capture & routing</span>
            </button>
          )}
          <button className="primary" onClick={() => show("New Lead")}>
            <Plus size={17} />
            Add Lead
          </button>
        </div>
      </header>
      <div className="pulse-grid">
        <section className="summary-tiles">
          {cards.map(([name, value, Icon, color, onClick], i) => (
            <button className="tile" key={name} style={tone(color)} onClick={onClick}>
              <span>
                <Icon size={16} />
                {name}
              </span>
              <strong>{data ? value : "…"}</strong>
              {i === 1 && manager && stale > 0 && <ArrowUpRight className="flag" size={17} />}
            </button>
          ))}
        </section>
        <section className="panel cohort">
          <div className="bar">
            <h3>Sales funnel</h3>
            <small>{data?.timezone} · by enquiry date</small>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {["", "Received", "Assigned", "Contacted", "Qualified", "Converted", "Lost"].map((h, i) => (
                    <th key={h}>
                      <span className="wide">{h}</span>
                      <span className="compact" title={h}>
                        {["", "In", "Own", "Talk", "Qual", "Won", "Lost"][i]}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {["Today", "Yesterday", "2 days ago"].map((d, n) => {
                  const cohort = base.filter((l) => days.get(l.id) === n)
                  const counts = [
                    cohort.length,
                    cohort.filter(tests.Assigned).length,
                    cohort.filter(contacted).length,
                    ...["Qualified", "Converted", "Closed Lost"].map(
                      (s) => cohort.filter((l) => status(l) === s).length,
                    ),
                  ]
                  return (
                    <tr key={d} className={day === n ? "selected" : ""}>
                      <td>
                        <button onClick={() => choose(day === n ? -1 : n)}>
                          <b>{d}</b>
                        </button>
                      </td>
                      {counts.map((num, j) => (
                        <td key={j}>
                          <button
                            aria-label={
                              d +
                              " " +
                              ["received", "assigned", "contacted", "qualified", "converted", "lost"][j] +
                              " " +
                              num
                            }
                            style={tone(
                              ["New", "Appointment", "Contacted", "Offer Made", "Converted", "Closed Lost"][j],
                            )}
                            onClick={() =>
                              choose(
                                n,
                                ["", "", "", "Qualified", "Converted", "Closed Lost"][j],
                                ["", "Assigned", "Reached"][j] || "",
                              )
                            }
                          >
                            <i>
                              <em style={{ width: (num * 100) / (cohort.length || 1) + "%" }} />
                            </i>
                            <b>{num}</b>
                          </button>
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      {data?.reviews.map((r: Row) => (
        <div key={r.id} className="panel bar">
          Identity review · {r.payload.leadName} · {r.payload.leadPhoneNumber} · {r.payload.leadEmail}
          <select
            aria-label="Match enquiry"
            value=""
            onChange={(e) => {
              if (confirm("Attach this enquiry to the selected lead?"))
                run("identity/" + r.id, { leadId: e.target.value })
            }}
          >
            <option value="">Attach to existing lead</option>
            {leads.map((l) => (
              <option value={l.id} key={l.id}>
                {l.leadName} · {l.leadPhoneNumber}
              </option>
            ))}
          </select>
        </div>
      ))}
      <div className="strip stage-strip">
        {["", ...stageList].map((t) => (
          <button
            key={t}
            className={"stage " + (stage === t ? "chosen" : "")}
            style={tone(t)}
            onClick={() => choose(day, t)}
          >
            {t && <i />}
            {t === "Attempting Contact" ? "Trying" : t === "Closed Lost" ? "Lost" : t || "All leads"}
            <b>{range.filter((l) => !t || status(l) === t).length}</b>
          </button>
        ))}
      </div>
      <div className="bar tools">
        <div className="actions">
          <div className="lookup">
            <Search size={17} />
            <input
              type="search"
              aria-label="Search leads"
              placeholder="Search leads, phone, project…"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <button className="act">
                <SlidersHorizontal size={15} />
                Filters{filterCount ? " · " + filterCount : ""}
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="max-h-[65vh] w-auto overflow-auto border-0 bg-transparent p-0 shadow-none"
            >
              <FilterMenu groups={groups} value={filters} onChange={refine} hints={false} />
            </PopoverContent>
          </Popover>
          <select aria-label="Queue" value={queue || "All queues"} onChange={(e) => setQueue(e.target.value)}>
            {options(Object.keys(tests))}
          </select>
          {(day !== -1 || filterCount > 0 || stage || queue || query) && (
            <button className="accent" onClick={reset}>
              {day !== -1 ? ["Today", "Yesterday", "2 days ago"][day] + " ×" : "Reset"}
            </button>
          )}
        </div>
        <SegmentedControl
          aria-label="Lead view"
          value={mode}
          onChange={(m) => {
            view(m)
            setStage("")
          }}
          options={[
            { value: "List", icon: <List size={15} />, label: "List" },
            { value: "Board", icon: <Columns3 size={15} />, label: "Board" },
          ]}
        />
      </div>
      {checked.length > 0 && (
        <div className="actions">
          <button className="primary" onClick={() => show("Schedule check-in")}>
            Schedule check-in · {checked.length}
          </button>
          <button onClick={() => check([])}>Clear selection</button>
        </div>
      )}
      <div className="split">
        <section className="stack">
          {mode === "List" ? (
            <div className="panel scroll" style={{ padding: 0, maxHeight: "78vh" }}>
              <table>
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select visible leads"
                        checked={!!rows.length && rows.slice(0, limit).every((l) => checked.includes(l.id))}
                        onChange={(e) => check(e.target.checked ? rows.slice(0, limit).map((l) => l.id) : [])}
                      />
                    </th>
                    {["Lead / source", "Stage", "Owner", "Follow-up", "Score"].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((l) => (
                    <tr
                      key={l.id}
                      data-click
                      className={selected?.id === l.id ? "selected" : ""}
                      onClick={() => pick(l.id)}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={"Select " + l.leadName}
                          checked={checked.includes(l.id)}
                          onChange={(e) =>
                            check(e.target.checked ? [...checked, l.id] : checked.filter((k) => k !== l.id))
                          }
                        />
                      </td>
                      <td>
                        <button className="identity">
                          <Person name={l.leadName} />
                          <span>
                            <b>{l.leadName || "Unnamed enquiry"}</b>
                            <small>
                              {l.leadSource} · {l.requirements?.project || l.leadPhoneNumber || l.leadEmail}
                            </small>
                          </span>
                        </button>
                      </td>
                      <td>{chip(status(l))}</td>
                      <td>
                        {owner(l)}
                        {missed(l) && <small className="warn">SLA missed</small>}
                      </td>
                      <td className={overdue(l) ? "warn" : ""}>
                        {stamp(next.get(l.id)?.followUpDate)}
                        <small>{next.get(l.id)?.followUpType}</small>
                      </td>
                      <td>
                        <b className="intent" style={tone(score(l) >= 70 ? "Qualified" : "Contacted")}>
                          {score(l)}
                        </b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="kanban">
              {stageList
                .filter((s) => !stage || s === stage)
                .map((s) => {
                  const col = rows.filter((l) => status(l) === s)
                  return (
                    <div
                      key={s}
                      className="lane"
                      style={tone(s)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        const k = e.dataTransfer.getData("text/plain")
                        if (rows.some((l) => l.id === k)) move(k, s)
                      }}
                    >
                      <b>
                        {s} · {col.length}
                      </b>
                      {col.slice(0, limit).map((l) => (
                        <button
                          key={l.id}
                          className="panel"
                          draggable
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", l.id)}
                          onClick={() => pick(l.id)}
                        >
                          <b>{l.leadName}</b>
                          <small>{l.requirements?.project || l.leadSource}</small>
                          <span className="bar">
                            {chip(l.priority)}
                            <b className="accent">{score(l)}/100</b>
                          </span>
                          {stamp(next.get(l.id)?.followUpDate)}
                        </button>
                      ))}
                    </div>
                  )
                })}
            </div>
          )}
          <div className="bar">
            <span>{data ? rows.length + " leads" : "Loading leads…"}</span>
            {rows.length > limit && (
              <button className="act" onClick={() => more(limit + 50)}>
                Show more
              </button>
            )}
          </div>
        </section>
        {selected ? (
          <Detail
            key={selected.id}
            {...{ l: selected, members, data, manager, setTab }}
            tasks={tasks.filter((f: Row) => f.leadId === selected.id)}
          />
        ) : (
          <aside className="panel">Select a lead or change the filters.</aside>
        )}
      </div>
      <Dialog open={!!modal} onOpenChange={(v) => !v && show("")}>
        <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl">
          <DialogTitle>{modal}</DialogTitle>
          <DialogDescription>Manage enquiries in your current workspace.</DialogDescription>
          {modal === "New Lead" ? (
            <NewLead leads={leads} open={open} close={() => show("")} />
          ) : modal === "Capture & routing" ? (
            <Campaigns members={members} />
          ) : (
            <form
              className="estate stack"
              onSubmit={async (e) => {
                e.preventDefault()
                const v = values(e.currentTarget)
                if (
                  await run(
                    "check-ins",
                    { ids: checked, channel: v.channel, when: new Date(v.when).toISOString() },
                    "Scheduled",
                  )
                ) {
                  show("")
                  check([])
                }
              }}
            >
              <p>
                Schedule the approved check-in template for {checked.length} selected leads. Only consented
                contacts are eligible.
              </p>
              <select name="channel">{options(["whatsapp", "sms", "email"])}</select>
              <Field name="when" type="datetime-local" label="Send at" required />
              <button disabled={pending} className="primary">
                Confirm schedule
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <LeadConversationDialog
        lead={selected || null}
        open={!!tab}
        onOpenChange={(v) => !v && setTab(null)}
        initialTab={tab || "overview"}
      />
    </div>
  )
}

function Detail({ l, data, members, tasks, manager, setTab }: any) {
  const { run, pending } = useAction()
  const [section, show] = useState("Overview")
  const { data: history = [] } = useData("leads/" + l.id + "/activity")
  const projects = useData("projects")
  const q = l.requirements || {}
  const opp = data.opportunities.filter((o: Row) => o.leadId === l.id)
  const visits = data.visits.filter((o: Row) => o.leadId === l.id)
  const patch = (body: any) => run("leads/" + l.id, body, "Lead updated", "patch")
  const urls: Row = {
    instagram: "https://ig.me/m/",
    snapchat: "https://www.snapchat.com/add/",
    x: "https://x.com/",
  }
  return (
    <aside className="panel stack rail enter">
      <div className="bar">
        <div className="identity">
          <Person name={l.leadName} large />
          <div>
            <h3>{l.leadName}</h3>
            <small>{q.project || l.leadAddress || l.leadSource}</small>
          </div>
        </div>
        {chip(status(l))}
      </div>
      <div className="bar">
        <span>
          {[l.leadPhoneNumber, l.leadEmail].filter(Boolean).join(" · ")}
          <small>
            {l.leadSource} / {q.campaign || "Direct"} · {stamp(l.createdDate)}
          </small>
        </span>
        <b className="accent" title="Interest 40 · budget 25 · timeline 25 · property 10">
          {score(l)}/100
        </b>
      </div>
      <div className="actions">
        <button className="act" onClick={() => setTab("calls")}>
          <Phone size={14} />
          Call
        </button>
        <button className="act whatsapp" onClick={() => setTab("whatsapp")}>
          <MessageCircle size={14} />
          WhatsApp
        </button>
        <button className="act" onClick={() => setTab("email")}>
          <Mail size={14} />
          Email
        </button>
        <button className="act" onClick={() => setTab("meta")}>
          Meta
        </button>
        {Object.keys(urls).map(
          (k) =>
            q[k] && (
              <a
                key={k}
                target="_blank"
                rel="noreferrer"
                className="act"
                href={urls[k] + encodeURIComponent(q[k])}
              >
                {k} ↗
              </a>
            ),
        )}
      </div>
      <div className="pair">
        <label>
          Stage
          <select value={status(l)} onChange={(e) => patch({ leadStatus: e.target.value })}>
            {options(stages)}
          </select>
        </label>
        <label>
          Owner
          <select
            disabled={!manager}
            value={l.assignedTo || ""}
            onChange={(e) => patch({ assignedTo: e.target.value || null })}
          >
            <option value="">Unassigned</option>
            {members.map((m: Row) => (
              <option key={m.id} value={m.userId}>
                {surname(m)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <SegmentedControl
        aria-label="Lead details"
        fullWidth
        variant="underline"
        options={["Overview", "Follow-up", "Sale", "History"].map((value) => ({ value, label: value }))}
        value={section}
        onChange={show}
      />
      {section === "Overview" && (
        <div className="next-step">
          <div className="bar">
            <b>
              <Clock3 size={15} /> {closed(l) ? "Last stage" : missed(l) ? "Response overdue" : "Next action"}
            </b>
            <small>{tasks.find((t: Row) => t.status === "pending")?.followUpType || l.priority}</small>
          </div>
          <button
            className="bar"
            onClick={() => show(closed(l) ? "History" : status(l) === "Qualified" ? "Sale" : "Follow-up")}
          >
            {closed(l)
              ? "Review activity"
              : status(l) === "Qualified"
                ? "Create opportunity or match units"
                : contacted(l)
                  ? "Schedule next follow-up"
                  : "Plan first contact"}
            <ArrowRight size={16} />
          </button>
        </div>
      )}
      {section === "Overview" && (
        <form
          className="stack enter"
          onSubmit={(e) => {
            e.preventDefault()
            const v = values(e.currentTarget)
            patch({
              priority: v.priority,
              notes: v.notes,
              consentStatus: v.consentStatus,
              requirements: { ...q, ...reqs(v), ...handles(v) },
            })
          }}
        >
          <div className="pair">
            <label>
              Priority
              <select name="priority" defaultValue={l.priority}>
                {options(["Urgent", "High", "Medium", "Low"])}
              </select>
            </label>
            <label>
              Contact & ad consent
              <select name="consentStatus" defaultValue={l.consentStatus}>
                {options(["unknown", "granted", "revoked"])}
              </select>
            </label>
          </div>
          <RequirementFields q={q} projects={projects.data} />
          <SocialFields q={q} />
          <label>
            Notes
            <textarea name="notes" defaultValue={l.notes} rows={3} />
          </label>
          <button disabled={pending} className="primary">
            Save changes
          </button>
        </form>
      )}
      {section === "Follow-up" && (
        <>
          <form
            className="stack enter"
            onSubmit={async (e) => {
              e.preventDefault()
              const v = values(e.currentTarget)
              const when = new Date(v.when).toISOString()
              if (v.channel === "site_visit") {
                if (!v.project) return toast.error("Choose a project")
                await run("site-visits", {
                  leadId: l.id,
                  scheduledAt: when,
                  propertyId: v.project,
                  notes: v.notes,
                })
              } else
                await run(
                  "followups",
                  { leadId: l.id, followUpDate: when, followUpType: v.channel, notes: v.notes },
                  "Reminder scheduled",
                )
            }}
          >
            <Field name="when" label="Local date & time" required type="datetime-local" />
            <label>
              Reminder channel
              <select name="channel">
                {options([
                  "call",
                  "whatsapp",
                  "instagram",
                  "snapchat",
                  "x",
                  "email",
                  "sms",
                  "site_visit",
                  "meeting",
                  "quote",
                ])}
              </select>
            </label>
            <label>
              Site visit property
              <select name="project">
                <PropertyOptions />
              </select>
            </label>
            <Field name="notes" label="Next action" />
            <button className="primary" disabled={pending}>
              Schedule
            </button>
          </form>
          {visits.map((v: Row) => (
            <div className="bar line" key={v.id}>
              Visit · {stamp(v.scheduledAt)} · {v.status}
              {v.status === "scheduled" && (
                <button
                  className="act"
                  onClick={() => {
                    const outcome = prompt("Visit outcome")
                    if (outcome) run("site-visits/" + v.id + "/complete", { outcome })
                  }}
                >
                  Complete visit
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {section === "Sale" && (
        <>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const v = values(e.currentTarget)
              run("leads/" + l.id + "/opportunity", { name: v.name, amount: Number(v.amount) })
            }}
          >
            <Field
              label="Opportunity"
              name="name"
              value={[l.leadName, q.project].filter(Boolean).join(" · ")}
              required
            />
            <Field name="amount" type="number" min={1} value={q.budget} label="Estimated value" required />
            <button className="act">Create opportunity</button>
          </form>
          {opp.map((o: Row) => (
            <div className="line" key={o.id}>
              {o.opportunityName} · {o.stage}
              <small>{money(Number(o.amount), data.currency)}</small>
              <Link className="accent" to={"/inventory?lead=" + l.id + "&opportunity=" + o.id}>
                Match inventory →
              </Link>
            </div>
          ))}
          <Link className="primary" to={"/inventory?lead=" + l.id}>
            Browse matching units
          </Link>
        </>
      )}
      {section === "History" && (
        <>
          <h4>Conversion feedback</h4>
          {data.events
            .filter((e: Row) => e.leadId === l.id)
            .map((e: Row) => (
              <div key={e.id}>
                {e.provider} · {e.eventName} · {e.status}
              </div>
            ))}
          <h4>Activity</h4>
          {history.map((h: Row) => (
            <div className="line" key={h.id}>
              <b>{h.title}</b>
              <small>
                {stamp(h.occurredAt)} · {h.description || h.metadata?.notes || h.metadata?.campaign}
              </small>
            </div>
          ))}
        </>
      )}
      <h4 className="line">Follow-ups</h4>
      {tasks
        .filter((f: Row) => ["pending", "overdue", "failed"].includes(f.status))
        .map((f: Row) => (
          <div className="bar" key={f.id}>
            <div>
              <b className={date(f) < Date.now() ? "warn" : ""}>
                {f.followUpType} · {stamp(f.followUpDate)}
              </b>
              <small>{f.failureReason || f.notes}</small>
            </div>
            <button
              className="act"
              onClick={() =>
                run(
                  "followups/" + f.id,
                  { status: f.providerJobId?.startsWith("approved:") ? "cancelled" : "completed" },
                  "Updated",
                  "patch",
                )
              }
            >
              {f.providerJobId?.startsWith("approved:") ? "Cancel send" : "Done"}
            </button>
          </div>
        ))}
    </aside>
  )
}
function PropertyOptions() {
  const { data = [] } = useData("site-properties")
  return (
    <>
      <option value="">Choose for site visit</option>
      {data.map((p: Row) => (
        <option key={p.id} value={p.id}>
          {p.title || p.propertyAddress}
        </option>
      ))}
    </>
  )
}
