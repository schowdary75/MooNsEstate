import { lazy, Suspense, useState } from "react"
import { Link, useSearchParams } from "react-router"
import { useData, useAction, tone, Field, values, money, stamp, options } from "./desk"
import { useAuth } from "./auth"

import { SegmentedControl } from "@/components/ui/segmented-control"
import { Boxes, LayoutGrid, Armchair } from "lucide-react"
const UnitExplorer = lazy(() => import("./UnitExplorer"))
const PlanImport = lazy(() => import("./PlanImport"))
const PropertyViewer = lazy(() => import("./PropertyViewer"))
const states = ["Available", "Hold", "Reserved", "Booked", "Sold", "Blocked"]
type Row = Record<string, any>
export function Stock({ structures, project, deals, canManage }: any) {
  const [compare, comparing] = useState(false)
  const [marked, mark] = useState<string[]>([])
  const [backTo, setView] = useState("Grid")
  const [params, updateParams] = useSearchParams()
  const openUnit = params.get("unit")
  const view = openUnit ? "Unit" : backTo
  function switchView(next: string, id = selected?.id) {
    const p = new URLSearchParams(params)
    if (next === "Unit") {
      if (id) {
        p.set("unit", id)
        updateParams(p)
      }
      return
    }
    setView(next)
    if (openUnit) {
      p.delete("unit")
      updateParams(p, { replace: true })
    }
  }
  const [leadId, choose] = useState(params.get("lead") || "")
  const [block, select] = useState(""),
    [unitId, pick] = useState(""),
    [query, search] = useState(""),
    [filter, set] = useState(""),
    [match, only] = useState(!!leadId)
  const { data } = useData("lead-desk")
  const { pending, run } = useAction()
  const q = data?.leads.find((l: Row) => l.id === leadId)?.requirements || {}
  const opportunities = data?.opportunities.filter((o: Row) => o.leadId === leadId) || []
  const units: Row[] = structures.flatMap((s: Row) =>
    [
      ...s.levels.map((l: Row) => ({ ...l, label: l.label || "Floor " + l.levelNumber })),
      { label: "Ground", units: s.unlevelledUnits },
    ].flatMap((l) =>
      l.units.map((u: Row) => ({
        ...u,
        block: s.name,
        kind: s.kind,
        floor: l.label,
        level: l.levelNumber || 0,
      })),
    ),
  )
  const buyerSelect = (
    <select
      aria-label="Buyer lead"
      value={leadId}
      onChange={(e) => {
        choose(e.target.value)
        only(!!e.target.value)
        set("")
      }}
    >
      <option value="">Choose buyer</option>
      {data?.leads.map((l: Row) => (
        <option key={l.id} value={l.id}>
          {l.leadName} · {l.leadPhoneNumber}
        </option>
      ))}
    </select>
  )
  const sample = compare && marked.length ? units.filter((u) => marked.includes(u.id)) : units
  const toggle = (id: string) => {
    pick(id)
    if (!compare) {
      switchView("Unit", id)
      requestAnimationFrame(() =>
        document.getElementById("flat-detail")?.scrollIntoView({ block: "start", behavior: "smooth" }),
      )
    }
    if (compare) mark((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }
  const available = sample.filter((u) => u.status === "Available")
  const filtered = units.filter(
    (u) =>
      (!block || u.block === block) &&
      (!filter || u.status === filter) &&
      [u.block, u.unitNumber, u.unitType, u.facing].join(" ").toLowerCase().includes(query.toLowerCase()) &&
      (!match ||
        (u.status === "Available" &&
          (!q.budget || (Number(u.listingPrice) > 0 && Number(u.listingPrice) <= q.budget)) &&
          (!q.type ||
            [u.unitType, u.kind].join(" ").toLowerCase().includes(q.type.toLowerCase()) ||
            (["Apartment", "Residential"].includes(q.type) &&
              /bhk|tower|block/i.test(u.unitType + " " + u.kind))))),
  )
  const selected = openUnit
    ? units.find((u) => u.id === openUnit)
    : filtered.find((u) => u.id === unitId) ||
      filtered.slice().sort((a, b) => Number(!!b.footprint) - Number(!!a.footprint) || b.level - a.level)[0]
  const deal =
    deals.find(
      (d: Row) => d.unitId === selected?.id && ["Booked", "Reserved", "AgreementExecuted"].includes(d.status),
    ) ||
    deals.find(
      (d: Row) => d.unitId === selected?.id && d.status === "Draft" && (!leadId || d.leadId === leadId),
    )
  const cost = (n: number) => money(n, data?.currency)
  const importer = canManage && (
    <Suspense fallback="Loading plan tools…">
      <PlanImport
        projectId={project.id}
        units={units as any}
        done={(id) => {
          search("")
          select("")
          only(false)
          set("")
          pick(id)
          setView("Site")
        }}
      />
    </Suspense>
  )
  if (!units.length)
    return <div className="estate panel">{importer}No units yet. Upload plans or use Generate inventory.</div>
  let pct = 0
  const gradient = states
    .map((s) => {
      const n = pct
      pct += (100 * sample.filter((u) => u.status === s).length) / sample.length
      return (tone(s) as any)["--tone"] + " " + n + "% " + pct + "%"
    })
    .join(",")
  return (
    <div className="estate stack">
      {view !== "Unit" && (
        <>
          {" "}
          {importer}
          <div className="panel bar stock-totals">
            <div className="actions">
              <div
                style={{
                  width: 52,
                  height: 52,
                  background: "conic-gradient(" + gradient + ",#d3d8e4 0)",
                  padding: 7,
                  borderRadius: "50%",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    background: "white",
                    borderRadius: "50%",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <b>{sample.length}</b>
                </div>
              </div>
              <div>
                <h3>
                  {compare && marked.length ? marked.length + " selected" : available.length + " for sale"}
                </h3>
                <small>
                  {project.name} · {structures.length} {structures.length === 1 ? "structure" : "structures"}
                </small>
              </div>
            </div>
            <div className="actions">
              {states.map((s) => (
                <button
                  key={s}
                  className={"stat " + (filter === s ? "active" : "")}
                  style={tone(s)}
                  onClick={() => {
                    set(filter === s ? "" : s)
                    only(false)
                  }}
                >
                  {s} · {sample.filter((u) => u.status === s).length}
                </button>
              ))}
            </div>
          </div>
          <div className="actions">
            <input
              type="search"
              value={query}
              placeholder="Unit, type or facing"
              onChange={(e) => search(e.target.value)}
            />
            <select value={block} onChange={(e) => select(e.target.value)}>
              <option value="">All blocks</option>
              {options(structures.map((s: Row) => s.name))}
            </select>
            {buyerSelect}
            <button
              className={compare ? "primary" : "act"}
              aria-pressed={compare}
              onClick={() => {
                comparing(!compare)
                mark([])
              }}
            >
              {compare ? "Finish selection" : "Select multiple"}
            </button>
            {leadId && (
              <button
                className={match ? "primary" : "act"}
                onClick={() => {
                  only(!match)
                  set("")
                }}
              >
                Match {q.type || "available"} {q.budget ? "≤ " + cost(q.budget) : ""}
              </button>
            )}
          </div>
          {compare && marked.length > 0 && (
            <div className="panel stack">
              <div className="bar">
                <h4>
                  {available.length} available ·{" "}
                  {cost(available.reduce((total, u) => total + Number(u.listingPrice || 0), 0))} listed
                </h4>
                <button className="accent" onClick={() => mark([])}>
                  Deselect all
                </button>
              </div>
              <div className="actions">
                {sample.map((u) => (
                  <button
                    key={u.id}
                    className="tag"
                    style={tone(u.status)}
                    onClick={() => mark((prev) => prev.filter((id) => id !== u.id))}
                  >
                    {u.block} #{u.unitNumber} ×
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      <div className="split" id="flat-detail" style={{ scrollMarginTop: 76 }}>
        <section className="stack">
          {view !== "Unit" && (
            <div className="bar">
              <SegmentedControl
                aria-label="Inventory view"
                value={view}
                onChange={switchView}
                options={[
                  { value: "Grid", label: "Grid", icon: <LayoutGrid size={16} /> },
                  { value: "Site", label: "3D site", icon: <Boxes size={16} /> },
                  { value: "Unit", label: "3D unit", icon: <Armchair size={16} /> },
                ]}
              />
              {view !== "Grid" && <small>Drag to orbit · pinch to zoom</small>}
            </div>
          )}
          {view === "Unit" && !selected && (
            <button className="act" onClick={() => switchView("Grid")}>
              Unit unavailable · Back to inventory
            </button>
          )}
          {view === "Unit" && selected && (
            <Suspense fallback={<p>Opening flat…</p>}>
              <UnitExplorer
                key={selected.id}
                unit={selected as any}
                manage={canManage}
                back={() => switchView(backTo)}
              />
            </Suspense>
          )}
          {selected && view === "Site" && (
            <Suspense fallback={<div className="panel">Preparing model…</div>}>
              <PropertyViewer
                units={units.filter((u) => !block || u.block === block)}
                visible={filtered.map((u) => u.id)}
                selected={selected}
                interior={false}
                pick={toggle}
              />
            </Suspense>
          )}
          {!filtered.length && (
            <p className="panel">
              No units match these filters.{" "}
              <button
                className="act"
                onClick={() => {
                  set("")
                  only(false)
                  search("")
                  select("")
                  setView("Grid")
                }}
              >
                Reset filters
              </button>
            </p>
          )}
          {view === "Grid" &&
            structures.map((s: Row) => {
              const list = filtered
                .filter((u) => u.structureId === s.id)
                .sort(
                  (a, b) =>
                    b.level - a.level || a.unitNumber.localeCompare(b.unitNumber, "en", { numeric: true }),
                )
              if (!list.length) return null
              return (
                <div key={s.id} className="panel stack">
                  <div className="bar">
                    <h3>{s.name}</h3>
                    <small>
                      {s.kind} · {list.length} units
                    </small>
                  </div>
                  <div className="levels">
                    {[...new Set(list.map((u) => u.floor))].map((f) => (
                      <div key={f} className="floor">
                        <b>{f}</b>
                        <div className="row">
                          {list
                            .filter((u) => u.floor === f)
                            .map((u) => (
                              <button
                                title={u.unitType + " · " + cost(Number(u.listingPrice))}
                                key={u.id}
                                onClick={() => toggle(u.id)}
                                aria-pressed={compare ? marked.includes(u.id) : selected === u}
                                className={
                                  "unit " +
                                  ((compare ? marked.includes(u.id) : u === selected) ? "active" : "")
                                }
                                style={tone(u.status)}
                              >
                                <b>#{u.unitNumber}</b>
                                <span>{u.carpetArea ? u.carpetArea + " ft²" : u.unitType}</span>
                                <span>{u.status}</span>
                              </button>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
        </section>
        {selected && (
          <aside className="panel stack enter rail" key={selected.id + leadId + selected.updatedDate}>
            {openUnit && buyerSelect}
            <div className="bar">
              <h3>
                {selected.block} · #{selected.unitNumber}
              </h3>
              <span className="tag" style={tone(selected.status)}>
                {selected.status}
              </span>
            </div>
            <small>
              {[
                selected.floor,
                selected.unitType,
                selected.facing,
                selected.carpetArea && selected.carpetArea + " ft²",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {["planUrl", "photoUrl"].map(
              (k) =>
                selected[k] && (
                  <a key={k} target="_blank" rel="noreferrer" href={selected[k]}>
                    <img
                      alt={k === "planUrl" ? "Unit plan" : "Property photograph"}
                      src={selected[k]}
                      referrerPolicy="no-referrer"
                      className="max-h-72 w-full rounded-xl object-contain"
                    />
                    <small>Open {k === "planUrl" ? "floor plan" : "photograph"} ↗</small>
                  </a>
                ),
            )}
            <div className="bar">
              <button
                className="act"
                onClick={() => {
                  switchView(view === "Unit" ? "Site" : "Unit")
                  document.querySelector(".split")?.scrollIntoView({ block: "center" })
                }}
              >
                <Boxes size={16} />
                {view === "Unit" ? "View site" : "Explore in 3D"}
              </button>
            </div>
            <h3>{selected.listingPrice ? cost(+selected.listingPrice) : "Price pending"}</h3>
            {canManage && (
              <details>
                <summary>Plans, photos & availability</summary>
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const v = values(e.currentTarget)
                    run(
                      "units/" + selected.id,
                      {
                        modelUrl: v.model || null,
                        planUrl: v.plan || null,
                        photoUrl: v.photo || null,
                        status: v.status,
                        listingPrice: v.price ? +v.price : undefined,
                      },
                      "Unit saved",
                      "patch",
                    )
                  }}
                >
                  <Field label="3D model · HTTPS GLB" name="model" value={selected.modelUrl} type="url" />
                  <Field label="Floor plan · HTTPS image" name="plan" value={selected.planUrl} type="url" />
                  <Field label="Photograph · HTTPS image" name="photo" value={selected.photoUrl} type="url" />
                  {["Available", "Hold", "Blocked"].includes(selected.status) && (
                    <>
                      <Field label="Listing price" name="price" type="number" value={selected.listingPrice} />
                      <select name="status" defaultValue={selected.status}>
                        {options(["Available", "Hold", "Blocked"])}
                      </select>
                    </>
                  )}
                  <button className="act" disabled={pending}>
                    Save unit
                  </button>
                </form>
              </details>
            )}
            {deal ? (
              <div className="stack line">
                <b>
                  {deal.dealNumber} · {deal.status}
                </b>
                <p>
                  {data?.leads.find((l: Row) => l.id === deal.leadId)?.leadName} · {cost(deal.netSaleValue)}
                </p>
                {deal.terms?.broker && (
                  <small>
                    Broker · {deal.terms.broker} · {deal.terms.commissionRate}%
                  </small>
                )}
                {deal.status === "Draft" && (
                  <>
                    {canManage &&
                      (deal.discount > 0 || Number(deal.netSaleValue) < Number(selected.listingPrice)) &&
                      !deal.approvedBy && (
                        <button className="act" onClick={() => run("deals/" + deal.id + "/approve")}>
                          Approve quoted price · {cost(deal.netSaleValue)}
                        </button>
                      )}
                    <button
                      disabled={pending}
                      className="primary"
                      onClick={() => run("deals/" + deal.id + "/reserve")}
                    >
                      Reserve unit
                    </button>
                  </>
                )}
                {canManage && deal.status === "Reserved" && (
                  <button
                    className="primary"
                    disabled={pending}
                    onClick={() => confirm("Approve this booking?") && run("deals/" + deal.id + "/book")}
                  >
                    Approve booking
                  </button>
                )}
                {canManage && deal.status === "Booked" && (
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const v = values(e.currentTarget)
                      if (confirm("Confirm signed agreement and mark sold?"))
                        run(
                          "deals/" + deal.id + "/execute",
                          {
                            agreementNumber: v.agreement,
                            documents: v.url ? [{ name: "Agreement", url: v.url }] : undefined,
                          },
                          "Sale recorded",
                        )
                    }}
                  >
                    <Field name="agreement" label="Signed agreement number" required />
                    <Field name="url" label="Private agreement link" type="url" />
                    <button disabled={pending} className="primary">
                      Record sale
                    </button>
                  </form>
                )}
                <Link className="act" to="/sales">
                  Payments & cancellations →
                </Link>
              </div>
            ) : ["Available", "Hold"].includes(selected.status) && leadId ? (
              <form
                className="stack line"
                onSubmit={(e) => {
                  e.preventDefault()
                  const v = values(e.currentTarget)
                  const grossPrice = +v.price,
                    discount = +v.discount,
                    amount = grossPrice - discount
                  run(
                    "deals",
                    {
                      leadId,
                      unitId: selected.id,
                      opportunityId: v.opp || null,
                      grossPrice,
                      discount,
                      terms: { broker: v.broker, commissionRate: +v.rate, offer: v.offer },
                      paymentSchedule: v.due
                        ? [
                            { label: "Booking", amount: +v.deposit, dueDate: v.due },
                            {
                              label: "Balance",
                              amount: amount - Number(v.deposit),
                              dueDate: v.final || v.due,
                            },
                          ]
                        : undefined,
                    },
                    "Draft created",
                  )
                }}
              >
                <h4>Prepare offer</h4>
                <label>
                  Opportunity
                  <select name="opp" defaultValue={params.get("opportunity") || ""}>
                    <option value="">No opportunity</option>
                    {opportunities.map((o: Row) => (
                      <option value={o.id} key={o.id}>
                        {o.opportunityName}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="pair">
                  <Field
                    label="Gross price"
                    name="price"
                    type="number"
                    value={selected.listingPrice}
                    min="1"
                    required
                  />
                  <Field label="Discount" name="discount" type="number" min="0" value={0} />
                  <Field label="Broker / partner" name="broker" />
                  <Field label="Broker %" name="rate" type="number" step="0.01" min="0" value={0} />
                </div>
                <Field label="Offer terms" name="offer" />
                <Field label="Booking deposit" name="deposit" type="number" min="0" value={0} />
                <div className="pair">
                  <Field label="Booking due" name="due" type="date" />
                  <Field label="Balance due" name="final" type="date" />
                </div>
                <button className="primary" disabled={pending}>
                  Create draft deal
                </button>
              </form>
            ) : (
              <small>
                {leadId ? "No actions available for this unit." : "Choose a lead above to create an offer."}
              </small>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

export function Attribution() {
  const { data } = useData("lead-desk")
  const { data: deals = [] } = useData("deals")
  const { user } = useAuth()
  const { run, pending } = useAction()
  if (!data) return null
  const campaigns = new Map<string, Row>()
  for (const l of data.leads) {
    const name = [l.leadSource || "Direct", l.requirements?.campaign].filter(Boolean).join(" / ")
    const group = campaigns.get(name) || {
      received: 0,
      qualified: 0,
      visits: 0,
      bookings: 0,
      sold: 0,
      revenue: 0,
    }
    group.received++
    if (["Qualified", "Appointment", "Offer Made", "Converted"].includes(l.leadStatus)) group.qualified++
    group.visits += data.visits.filter((v: Row) => v.leadId === l.id && v.status === "completed").length
    for (const d of deals.filter((d: Row) => d.leadId === l.id)) {
      if (d.status === "Booked" || d.status === "AgreementExecuted") group.bookings++
      if (d.status === "AgreementExecuted") {
        group.sold++
        group.revenue += Number(d.netSaleValue)
      }
    }
    campaigns.set(name, group)
  }
  return (
    <section className="estate">
      <div className="panel stack">
        <div className="bar">
          <h3>Acquisition to sale</h3>
          {["organization_admin", "organization_owner", "platform_owner", "marketing_manager"].includes(
            user?.role || "",
          ) && (
            <div className="actions">
              {["google/dispatch", "meta/conversions/retry"].map((p, i) => (
                <button
                  key={p}
                  className="act"
                  disabled={pending}
                  onClick={() =>
                    confirm("Submit queued conversions to the configured provider?") &&
                    run(p, {}, "Dispatch finished")
                  }
                >
                  {i ? "Meta" : "Google"} · submit
                </button>
              ))}
            </div>
          )}
        </div>
        <small>
          First enquiry attribution · current qualified or later stages · completed visits · approved bookings
          including sales · executed value, before collections. Only deals visible to your role are included.
        </small>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Source / campaign",
                  "Received",
                  "Qualified+",
                  "Visits",
                  "Bookings",
                  "Sales",
                  "Agreement value",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...campaigns].map(([name, g]) => (
                <tr key={name}>
                  <td>
                    <b>{name}</b>
                  </td>
                  {[
                    g.received,
                    g.qualified,
                    g.visits,
                    g.bookings,
                    g.sold,
                    money(g.revenue, data.currency),
                  ].map((v, i) => (
                    <td key={i}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions">
          {["queued", "submitted", "sent", "failed"].map((s) => (
            <span className="tag" key={s}>
              {s} · {data.events.filter((e: Row) => e.status === s).length}
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}

export function ProjectRecords({ view, structures, projectId }: any) {
  const { user } = useAuth()
  const manager = [
    "organization_admin",
    "organization_owner",
    "platform_owner",
    "sales_manager",
    "finance",
  ].includes(user?.role || "")
  const { data, error } = useData("projects/" + projectId + "/records", manager && view !== "media")
  const { data: staff = [] } = useData("memberships", view === "audit" && manager)
  const { run, pending } = useAction()
  const link = (url?: string, label = "Open file") =>
    url?.startsWith("https://") ? (
      <a href={url} target="_blank" rel="noreferrer" className="accent">
        {label} ↗
      </a>
    ) : null
  if (view === "media") {
    const units = structures.flatMap((s: Row) =>
      [...s.unlevelledUnits, ...s.levels.flatMap((l: Row) => l.units)]
        .filter((u: Row) => u.planUrl || u.photoUrl || u.modelUrl)
        .map((u: Row) => ({ ...u, block: s.name })),
    )
    return (
      <section className="estate stack">
        <h3>Media & plans</h3>
        {!units.length && <p>Add unit photos, floor plans and GLB links from Availability.</p>}
        <div className="metrics">
          {units.map((u: Row) => (
            <article className="panel stack" key={u.id}>
              <b>
                {u.block} · #{u.unitNumber}
              </b>
              {[u.photoUrl, u.planUrl].map(
                (url, i) =>
                  url?.startsWith("https://") && (
                    <a key={i} href={url} target="_blank" rel="noreferrer">
                      <img
                        alt={i ? "Floor plan" : "Photo"}
                        className="rounded-xl h-40 w-full object-contain"
                        src={url}
                        referrerPolicy="no-referrer"
                      />
                    </a>
                  ),
              )}
              {link(u.modelUrl, "3D model")}
            </article>
          ))}
        </div>
      </section>
    )
  }
  if (!manager) return <p>Manager or finance access required.</p>
  if (!data) return <p>{error ? "Unable to load project records." : "Loading project records…"}</p>
  const deals: Row[] = data.deals
  return (
    <section className="estate stack">
      <div className="panel stack">
        {view === "documents" ? (
          <>
            <h3>Project documents</h3>
            <form
              className="bar"
              onSubmit={async (e) => {
                e.preventDefault()
                const form = e.currentTarget,
                  v = values(form)
                if (
                  await run("estate", {
                    kind: "Project document",
                    projectId,
                    title: v.title,
                    details: { url: v.url },
                  })
                )
                  form.reset()
              }}
            >
              <Field name="title" label="Document name" required />
              <Field name="url" type="url" label="Protected HTTPS link" required />
              <button disabled={pending} className="act">
                Link document
              </button>
            </form>
            {data.docs.map((doc: Row) => (
              <div key={doc.id}>{link(doc.details.url, doc.title)}</div>
            ))}
            {deals.map(
              (d) =>
                Array.isArray(d.documents) &&
                d.documents.map((doc: Row) => (
                  <div key={d.id + doc.url}>{link(doc.url, d.dealNumber + " · " + doc.name)}</div>
                )),
            )}
          </>
        ) : view === "collections" ? (
          <>
            <h3>Collections</h3>
            {!deals.length && (
              <small>Booking schedules and receipts will appear when you create a deal.</small>
            )}
            {deals.map((d) => {
              const receipts: Row[] = data.receipts.filter((r: Row) => r.dealId === d.id)
              const paid = receipts.reduce((a, b) => a + Number(b.amount), 0)
              return (
                <div key={d.id} className="line stack">
                  <div className="bar">
                    <b>
                      {d.dealNumber} · {d.status}
                    </b>
                    <span>
                      Received {money(paid, d.currency)}{" "}
                      {d.status !== "Cancelled" && " · Balance " + money(d.netSaleValue - paid, d.currency)}
                    </span>
                  </div>
                  {Array.isArray(d.paymentSchedule) &&
                    d.paymentSchedule.map((p: Row) => (
                      <div key={p.label + p.dueDate}>
                        {p.label} · {stamp(p.dueDate)} · {money(+p.amount, d.currency)}
                      </div>
                    ))}
                  {receipts.map((r) => (
                    <small key={r.id}>
                      Receipt {r.reference || r.id} · {stamp(r.paidAt)} · {money(+r.amount, d.currency)}
                    </small>
                  ))}
                </div>
              )
            })}
          </>
        ) : (
          <>
            <h3>Latest project activity</h3>
            {!data.audit.length && <small>There are no recorded actions yet.</small>}
            {data.audit.map((a: Row) => (
              <div key={a.id} className="bar line">
                <b>{a.action}</b>
                {staff.find((s: Row) => s.userId === a.actorUserId)?.user.username ||
                  a.actorUserId ||
                  "System"}
                <small>{stamp(a.createdDate)}</small>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  )
}
