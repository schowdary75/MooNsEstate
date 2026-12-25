import { useAuth } from "./auth"
import { useState } from "react"
import { useAction, useData, options, Field, values, money, stamp } from "./desk"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { toast } from "sonner"
type Row = Record<string, any>
const sum = (rows: Row[], key = "amount") => rows.reduce((a, r) => a + Number(r[key] || 0), 0)
const today = () => new Date().toISOString().slice(0, 10)
const link = (url?: string) =>
  url?.startsWith("https://") ? (
    <a className="accent" href={url} target="_blank" rel="noreferrer">
      Open document ↗
    </a>
  ) : null
const trades = ["General", "Electrical", "Plumbing", "HVAC", "Civil"]
const groups: Record<string, string[]> = {
  Service: [
    "Work order",
    "Complaint",
    "Defect",
    "Warranty",
    "Inspection",
    "Inspection plan",
    "Handover",
    "Update",
  ],
  Facilities: ["Asset", "Material", "Meter", "Vendor", "Service agreement", "Project document"],
  Rentals: ["Lease", "Rent"],
  Partners: ["Broker", "Transfer", "Commission"],
  Finance: [
    "Budget",
    "Purchase order",
    "Vendor invoice",
    "Expense",
    "Payroll",
    "Refund",
    "Credit note",
    "Depreciation",
    "Journal",
  ],
}
const labels = (items: Row[], name = "name") =>
  items.map((i) => (
    <option key={i.id} value={i.id}>
      {i[name]}
    </option>
  ))

export function EstatePage() {
  const { user } = useAuth()
  const manager = [
    "organization_admin",
    "platform_owner",
    "organization_owner",
    "finance",
    "sales_manager",
  ].includes(user?.role || "")
  const { data, error } = useData("estate", manager)
  const { pending, run } = useAction()
  const [project, pick] = useState(""),
    [tab, show] = useState("Service"),
    [kind, set] = useState(""),
    [filter, find] = useState("")
  const { data: members = [] } = useData("memberships")
  const inventory = useData("projects/" + project + "/inventory", !!project)
  if (!manager) return <Assigned />
  if (error) return <p>Estate operations require manager or finance access.</p>
  if (!data) return <p>Loading operations…</p>
  const currency = (n: number) => money(n, data.org.currency)
  const items: Row[] = data.items.filter((x: Row) => !project || x.projectId === project)
  const entries: Row[] = data.entries.filter((x: Row) => !project || x.projectId === project)
  const deals: Row[] = data.deals.filter((x: Row) => !project || x.projectId === project)
  const units =
    inventory.data?.structures.flatMap((s: Row) =>
      [...s.unlevelledUnits, ...s.levels.flatMap((l: Row) => l.units)].map((u: Row) => ({
        ...u,
        name: s.name + " · " + u.unitNumber,
      })),
    ) || []
  const staff = members.map((m: Row) => ({ id: m.userId, name: m.user.username }))
  const actions = (i: Row) =>
    i.status === "Pending"
      ? ["Approve", "Reject"]
      : ["Due", "Payable"].includes(i.status)
        ? ["Pay"]
        : i.status === "Active"
          ? i.kind === "Lease"
            ? ["Renew", "End"]
            : ["End"]
          : i.status === "Open"
            ? ["Assign", "Start", "Resolve"]
            : i.status === "In progress"
              ? ["Assign", "Resolve"]
              : []
  const act = (id: string, action: string, extra: Row = {}) => {
    const request: Row = { action, ...extra }
    if (action === "Link buyer")
      request.email = prompt("Verified buyer portal email. This grants access to documents and receipts.")
    if (action === "Resolve") request.notes = prompt("Resolution visible to the resident")
    if (action === "Renew") request.end = prompt("New lease end (YYYY-MM-DD)")
    if (["Resolve", "Renew", "Link buyer"].includes(action) && !request.notes && !request.end && !request.email)
      return
    if (
      ["Approve", "Reject", "Pay", "End"].includes(action) &&
      !confirm(action + " this record? Payments record funds already exchanged.")
    )
      return
    run("estate/" + id + "/action", request, "Record updated")
  }
  const list = items.filter(
    (i) =>
      groups[tab]?.includes(i.kind) &&
      [i.title, i.kind, i.status, i.details?.notes].join(" ").toLowerCase().includes(filter.toLowerCase()),
  )
  const selectedKinds =
    groups[tab]?.filter((k) => data.kinds.includes(k) && (data.canPost || !["Lease", "Transfer"].includes(k))) ||
    []
  const overdue = items.filter((i) => i.kind === "Rent" && i.status === "Due" && Date.parse(i.dueAt) < Date.now())
  const metric = [
    [
      "Open work orders",
      items.filter((i) => i.kind === "Work order" && ["Open", "In progress"].includes(i.status)).length,
    ],
    ["Active leases", items.filter((i) => i.kind === "Lease" && i.status === "Active").length],
    ["Rent in arrears", currency(sum(overdue))],
    ["Awaiting approval", items.filter((i) => i.status === "Pending").length],
  ]
  const balances: Record<string, number> = {}
  for (const e of entries) {
    balances[e.debit] = (balances[e.debit] || 0) + Number(e.amount)
    balances[e.credit] = (balances[e.credit] || 0) - Number(e.amount)
  }
  const costs = data.accounts.slice(data.accounts.indexOf("Marketing"))
  const projectOf = (id: string) => data.projects.find((p: Row) => p.id === id)?.name
  return (
    <div className="estate stack">
      <header className="bar page-line">
        <div>
          <small>{data.org.name}</small>
          <h2>Estate operations</h2>
        </div>
        <select value={project} aria-label="Project" onChange={(e) => pick(e.target.value)}>
          <option value="">All projects</option>
          {labels(data.projects)}
        </select>
      </header>
      <div className="metrics">
        {metric.map(([k, n]) => (
          <div className="metric panel" key={k}>
            <small>{k}</small>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      <div className="strip">
        {[...Object.keys(groups), "Buyers", ...(data.canPost ? ["Ledger", "Project costs", "Statements"] : [])]
          .filter((t) => data.canPost || t !== "Finance")
          .map((t) => (
            <button
              className={tab === t ? "primary" : "act"}
              key={t}
              onClick={() => {
                show(t)
                find("")
              }}
            >
              {t}
            </button>
          ))}
      </div>
      {groups[tab] && (
        <section className="panel stack enter" key={tab}>
          <div className="bar">
            <input placeholder="Search records" value={filter} onChange={(e) => find(e.target.value)} />
            <div className="actions">
              {data.canPost && (
                <button className="act" onClick={() => act("all", "Run schedules")}>
                  Process due schedules
                </button>
              )}
              <button
                className="primary"
                onClick={() => (project ? set(selectedKinds[0]) : toast.info("Select a project first"))}
              >
                + New record
              </button>
            </div>
          </div>
          {!project && <small>Choose a project above to create records.</small>}
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {["Record", "Project", "Assigned to", "Status", "Due", "Amount", "Actions"].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <details>
                        <summary>
                          <b>{i.title}</b>
                        </summary>
                        <p style={{ whiteSpace: "normal", maxWidth: 320 }}>{i.details?.notes}</p>
                        {link(i.details?.url)}
                        {Object.entries(i.details || {})
                          .filter(([k]) => !["notes", "url"].includes(k))
                          .map(([k, v]) => (
                            <small key={k}>
                              {k} · {String(v)}
                            </small>
                          ))}
                        <small>{units.find((u: Row) => u.id === i.unitId)?.name}</small>
                      </details>
                      <small>{i.kind}</small>
                    </td>
                    <td>{projectOf(i.projectId)}</td>
                    <td>{staff.find((s: Row) => s.id === i.ownerId)?.name || "—"}</td>
                    <td>
                      <span className="tag">{i.status}</span>
                    </td>
                    <td
                      className={
                        Date.parse(i.dueAt) < Date.now() && ["Due", "Open", "Payable"].includes(i.status)
                          ? "warn"
                          : ""
                      }
                    >
                      {stamp(i.dueAt)}
                    </td>
                    <td>{i.amount ? currency(+i.amount) : "—"}</td>
                    <td>
                      <div className="actions">
                        {actions(i).map((a) =>
                          a === "Assign" ? (
                            <select
                              aria-label="Assign"
                              key={a}
                              value=""
                              onChange={(e) => act(i.id, a, { ownerId: e.target.value })}
                            >
                              <option value="">Assign</option>
                              {labels(staff)}
                            </select>
                          ) : (
                            <button className="act" disabled={pending} key={a} onClick={() => act(i.id, a)}>
                              {a === "Pay" ? "Record payment" : a}
                            </button>
                          ),
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!list.length && <small>No matching records.</small>}
        </section>
      )}
      {tab === "Buyers" && (
        <section className="panel stack">
          <h3>Booking and agreement access</h3>
          <small>
            Verify the buyer before linking their portal account. Use an approved transfer to change ownership.
          </small>
          {deals
            .filter((d) => ["Booked", "AgreementExecuted"].includes(d.status))
            .map((d) => (
              <div className="bar line" key={d.id}>
                <b>{d.dealNumber}</b>
                {projectOf(d.projectId)} · {currency(+d.netSaleValue)}
                {d.buyerProfileId ? (
                  "Linked"
                ) : data.canPost ? (
                  <button className="act" onClick={() => act(d.id, "Link buyer")}>
                    Link buyer
                  </button>
                ) : (
                  "Pending"
                )}
              </div>
            ))}
        </section>
      )}
      {tab === "Statements" && <Statements />}
      {tab === "Ledger" && (
        <section className="panel stack">
          <h3>Account balances</h3>
          <small>Debit is positive. Credit is negative. Only posted journal entries appear here.</small>
          <div className="metrics">
            {Object.entries(balances).map(([k, v]) => (
              <div className="panel" key={k}>
                {k}
                <h4>{currency(v)}</h4>
              </div>
            ))}
          </div>
          <h3>General ledger</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {["Date", "Project", "Entry", "Debit", "Credit", "Amount", "Bank reference"].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td>{stamp(e.postedAt)}</td>
                    <td>{projectOf(e.projectId)}</td>
                    <td>
                      {e.description}
                      <small>{e.reference}</small>
                    </td>
                    <td>{e.debit}</td>
                    <td>{e.credit}</td>
                    <td>{currency(+e.amount)}</td>
                    <td>
                      {e.bankReference ||
                        ([e.credit, e.debit].includes("Bank") && (
                          <button
                            className="act"
                            onClick={() => {
                              const bankReference = prompt("Bank statement reference")
                              if (bankReference)
                                run("ledger/" + e.id + "/reconcile", {
                                  bankReference,
                                  amount: Number(prompt("Statement amount")),
                                })
                            }}
                          >
                            Reconcile
                          </button>
                        ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {tab === "Project costs" && (
        <section className="stack">
          {data.projects
            .filter((p: Row) => !project || project === p.id)
            .map((p: Row) => {
              const sales = deals.filter((d) => d.projectId === p.id && d.status === "AgreementExecuted")
              const ids = deals.filter((d) => d.projectId === p.id).map((d) => d.id)
              const expenses = sum(data.expenses.filter((x: Row) => ids.includes(x.dealId)))
              const collected = sum(data.receipts.filter((x: Row) => ids.includes(x.dealId)))
              const budget = sum(
                items.filter((i) => i.kind === "Budget" && i.projectId === p.id && i.status === "Approved"),
              )
              const lines = entries.filter((e) => e.projectId === p.id)
              const totals = costs.map((k: string) => ({
                label: k,
                amount: sum(lines.filter((e) => e.debit === k)) - sum(lines.filter((e) => e.credit === k)),
              }))
              const cost =
                sum(totals) +
                sum(sales, "baseCost") +
                sum(sales, "brokerage") +
                sum(sales, "directExpenses") +
                expenses
              return (
                <div className="panel stack" key={p.id}>
                  <h3>{p.name}</h3>
                  <div className="metrics">
                    {[
                      ["Executed value", sum(sales, "netSaleValue")],
                      ["Receipts", collected],
                      ["Approved budget", budget],
                      ["Recorded costs", cost],
                    ].map(([k, v]) => (
                      <div key={k}>
                        {k}
                        <h3>{currency(Number(v))}</h3>
                      </div>
                    ))}
                  </div>
                  <div className="actions">
                    {totals.map((r: Row) => (
                      <span key={r.label} className="tag">
                        {r.label} · {currency(r.amount)}
                      </span>
                    ))}
                  </div>
                  <small>
                    Costs include posted expenses, sold-unit base costs, brokerage, direct costs and separate deal
                    expenses. Record each cost once. Receipts include confirmed deposits.
                  </small>
                </div>
              )
            })}
        </section>
      )}
      <Dialog open={!!kind} onOpenChange={(v) => !v && set("")}>
        <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl">
          <DialogTitle>New record · {projectOf(project)}</DialogTitle>
          <DialogDescription>
            Enter amounts in {data.org.currency}. Approval records a decision in this workspace. It does not
            transfer funds.
          </DialogDescription>
          <form
            className="estate stack"
            key={kind}
            onSubmit={async (e) => {
              e.preventDefault()
              const v = values(e.currentTarget)
              const num = (k: string) => (v[k] ? +v[k] : undefined)
              const data = {
                projectId: project,
                kind,
                title: v.title,
                unitId: v.unit || undefined,
                ownerId: v.owner || undefined,
                parentId: v.parent || undefined,
                dealId: v.deal || undefined,
                buyerEmail: v.email || undefined,
                dueAt: v.due || undefined,
                amount: num("amount"),
                details: {
                  notes: v.notes,
                  url: v.url || undefined,
                  trade: v.trade,
                  interval: num("interval"),
                  end: v.end,
                  quantity: num("quantity"),
                  previous: num("previous"),
                  rate: num("rate"),
                  debit: v.debit,
                  credit: v.credit,
                  category: v.category,
                  months: num("months"),
                },
              }
              if (await run("estate", data)) set("")
            }}
          >
            <label>
              Type
              <select value={kind} onChange={(e) => set(e.target.value)}>
                {options(selectedKinds)}
              </select>
            </label>
            <Field name="title" label="Title / reference" required />
            <div className="pair">
              <label>
                Unit
                <select name="unit">
                  <option value="">Project level</option>
                  {labels(units)}
                </select>
              </label>
              <label>
                Assignee
                <select name="owner">
                  <option value="">Unassigned</option>
                  {labels(staff)}
                </select>
              </label>
              <label>
                Related record
                <select name="parent">
                  <option value="">None</option>
                  {labels(items, "title")}
                </select>
              </label>
              <label>
                Deal
                <select name="deal">
                  <option value="">None</option>
                  {labels(deals, "dealNumber")}
                </select>
              </label>
              <Field name="due" type="date" label={kind === "Lease" ? "First rent due" : "Due / first run"} />
              {kind !== "Meter" && (
                <Field
                  name="amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  label={["Lease", "Depreciation"].includes(kind) ? "Monthly amount" : "Amount"}
                />
              )}
              {["Lease", "Handover", "Transfer", "Update", "Warranty", "Defect"].includes(kind) && (
                <Field name="email" type="email" label="Resident account email" />
              )}
              {kind === "Lease" && <Field name="end" type="date" label="Lease ends" required />}
              {["Meter", "Material"].includes(kind) && (
                <Field
                  name="quantity"
                  type="number"
                  label={kind === "Meter" ? "Current reading" : "Quantity on hand"}
                />
              )}
              {kind === "Meter" && (
                <>
                  <Field name="previous" type="number" label="Previous reading" />
                  <Field name="rate" type="number" step="0.01" label="Rate" />
                </>
              )}
              {kind === "Inspection plan" && (
                <Field name="interval" type="number" min={1} label="Repeat every N days" required />
              )}
              {kind === "Depreciation" && <Field name="months" type="number" label="Months" required />}
              {["Inspection plan", "Service agreement", "Work order"].includes(kind) && (
                <label>
                  Trade<select name="trade">{options(trades)}</select>
                </label>
              )}
              {kind === "Journal" &&
                ["debit", "credit"].map((k) => (
                  <label key={k}>
                    {k}
                    <select name={k}>{options(data.accounts)}</select>
                  </label>
                ))}
              {["Expense", "Vendor invoice"].includes(kind) && (
                <label>
                  Cost category<select name="category">{options(costs)}</select>
                </label>
              )}
            </div>
            <Field name="url" type="url" label="Protected document link (HTTPS)" />
            <label>
              Notes
              <textarea name="notes" />
            </label>
            {kind === "Update" && (
              <small>
                Project updates without a unit or resident are visible to all linked residents on the project.
              </small>
            )}
            <button disabled={pending} className="primary">
              Create record
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function Resident() {
  const { data } = useData("portal/estate")
  const { run, pending } = useAction()
  if (!data || (!data.items.length && !data.units.length)) return null
  return (
    <section className="estate stack mb-6">
      <h3>My properties & service requests</h3>
      {data.deals.map((d: Row) => {
        const receipts = data.receipts.filter((r: Row) => r.dealId === d.id)
        return (
          <div key={d.id} className="panel stack">
            <div className="bar">
              <h4>
                {d.dealNumber} · {d.status}
              </h4>
              <b>Outstanding {money(+d.netSaleValue - sum(receipts), d.currency)}</b>
            </div>
            {d.agreementNumber && <div>Agreement · {d.agreementNumber}</div>}
            {Array.isArray(d.documents) &&
              d.documents.map((doc: Row) => (
                <div key={doc.url}>
                  {doc.name} · {link(doc.url)}
                </div>
              ))}
            {Array.isArray(d.paymentSchedule) &&
              d.paymentSchedule.map((s: Row) => (
                <div key={s.label}>
                  {s.label} · {stamp(s.dueDate)} · {money(+s.amount, d.currency)}
                </div>
              ))}
            {receipts.map((r: Row) => (
              <div key={r.id}>
                Receipt {r.reference || r.id} · {stamp(r.paidAt)} · {money(+r.amount, d.currency)}
              </div>
            ))}
          </div>
        )
      })}
      {data.items.map((i: Row) => (
        <div className="panel" key={i.id}>
          <div className="bar">
            <b>
              {i.kind} · {i.title}
            </b>
            <span className="tag">{i.status}</span>
          </div>
          <small>
            {stamp(i.updatedDate)} · {i.details.notes} {i.details.resolution}
          </small>
          {i.amount && (
            <p>
              {i.amount} · {stamp(i.dueAt)}
            </p>
          )}
          {link(i.details.url)}
        </div>
      ))}
      {data.units.length > 0 && (
        <details className="panel">
          <summary>Report a fault or request service</summary>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              if (await run("portal/faults", values(form), "Service request received")) form.reset()
            }}
          >
            <label>
              Unit<select name="unitId">{labels(data.units, "unitNumber")}</select>
            </label>
            <label>
              Request<select name="kind">{options(["Work order", "Complaint", "Defect", "Warranty"])}</select>
            </label>
            <label>
              Service<select name="trade">{options(trades)}</select>
            </label>
            <Field label="Issue" name="title" required />
            <label>
              Description
              <textarea name="notes" />
            </label>
            <button disabled={pending} className="primary">
              Submit request
            </button>
          </form>
        </details>
      )}
    </section>
  )
}

function Statements() {
  const { data = [], isPending, error } = useData("estate/statements")
  if (error) return <p>Unable to load statements.</p>
  if (isPending) return <p>Loading statements…</p>
  return (
    <section className="stack">
      <h3>Company statements</h3>
      <small>
        All projects across your finance workspaces, from posted journals only. Each company uses its own currency.
        These are management reports.
      </small>
      {data.map((c: Row) => (
        <section key={c.id} className="panel stack">
          <h3>
            {c.name} · {c.currency}
          </h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Project",
                    "Income",
                    "Expenses",
                    "Net income",
                    "Assets",
                    "Liabilities",
                    "Equity incl. result",
                    "Bank",
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ...c.projects,
                  {
                    id: "total",
                    name: "Company total",
                    ...Object.fromEntries(
                      ["income", "expenses", "assets", "liabilities", "equity", "cash"].map((k) => [
                        k,
                        sum(c.projects, k),
                      ]),
                    ),
                  },
                ].map((p) => {
                  const result = p.income - p.expenses
                  return (
                    <tr key={p.id}>
                      <td>
                        <b>{p.name}</b>
                      </td>
                      {[p.income, p.expenses, result, p.assets, p.liabilities, p.equity + result, p.cash].map(
                        (v, i) => (
                          <td key={i}>{money(v, c.currency)}</td>
                        ),
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </section>
  )
}
function Assigned() {
  const { data = [], error, isPending } = useData("estate/assigned")
  const { run, pending } = useAction()
  return (
    <div className="estate stack">
      <h2>My work orders & inspections</h2>
      {isPending
        ? "Loading…"
        : error
          ? "Unable to load assigned work."
          : !data.length
            ? "No open work assigned."
            : null}
      {data.map((i: Row) => (
        <article key={i.id} className="panel stack">
          <div className="bar">
            <h3>{i.title}</h3>
            <span className="tag">{i.status}</span>
          </div>
          <p>{[i.project, i.unit, i.details.trade, i.dueAt && stamp(i.dueAt)].filter(Boolean).join(" · ")}</p>
          <p>{i.details.notes}</p>
          {link(i.details.url)}
          <div className="actions">
            {i.status === "Open" && (
              <button
                className="act"
                disabled={pending}
                onClick={() => run("estate/" + i.id + "/action", { action: "Start" })}
              >
                Start
              </button>
            )}
            <button
              className="primary"
              disabled={pending}
              onClick={() => {
                const notes = prompt("Resolution visible to the resident")
                if (notes) run("estate/" + i.id + "/action", { action: "Resolve", notes })
              }}
            >
              Resolve
            </button>
          </div>
        </article>
      ))}
    </div>
  )
}
