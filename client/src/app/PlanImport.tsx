import { useState, lazy, Suspense } from "react"
import { FileUp, Trash2, Check, PenTool } from "lucide-react"
import { useAction } from "./desk"
import { repeatSheet } from "./plan"
import type { Sheet, Point, Outline } from "./plan"
import type { Unit3D } from "./property-model"
const Viewer = lazy(() => import("./PropertyViewer"))

export default function PlanImport({
  projectId,
  units,
  done,
}: {
  projectId: string
  units: Unit3D[]
  done: (id: string) => void
}) {
  const [sheets, set] = useState<Sheet[]>([]),
    [page, go] = useState(0),
    [active, focus] = useState(0),
    [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [preview, show] = useState(false),
    [path, draw] = useState<Point[] | null>(null)
  const [through, until] = useState("")
  const { pending, run } = useAction()
  const sheet = sheets[page]
  const change = (s: Sheet) => {
    set(sheets.map((v, i) => (i === page ? s : v)))
    show(false)
  }
  const update = (rows: Outline[]) => change({ ...sheet, rows })
  const upload = async (files: File[]) => {
    fail("")
    show(false)
    draw(null)
    try {
      wait("Loading plan reader…")
      const { readPlan } = await import("./read-plan")
      const added: Sheet[] = []
      for (const file of files) {
        wait("Reading " + file.name + "…")
        for (const s of await readPlan(file)) {
          const defaultBlock =
            s.block || ([...new Set(units.map((u) => u.block))].length === 1 ? units[0].block : "")
          s.block = defaultBlock
          s.rows = s.rows.map((r) => {
            const matches = units.filter(
              (u) => (!defaultBlock || u.block === defaultBlock) && u.unitNumber === r.unitNumber,
            )
            return {
              ...r,
              block: r.block || defaultBlock || (matches.length === 1 ? matches[0].block : ""),
              level: !s.level && matches.length === 1 ? matches[0].level : r.level,
            }
          })
          if (s.rows.length && s.rows.every((r) => r.level === s.rows[0].level)) s.level = s.rows[0].level
          added.push(s)
        }
      }
      set([...sheets, ...added])
      show(added.some((s) => s.rows.length > 0))
      go(sheets.length)
      focus(0)
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not read this plan.")
    } finally {
      wait("")
    }
  }
  const rows = sheets.flatMap((s) => s.rows)
  const lookup = new Map(units.map((u) => [JSON.stringify([u.block, u.unitNumber]), u]))
  const seen = new Set<string>()
  let invalid = false,
    created = 0
  const mapped = rows.map((r, i) => {
    const u = lookup.get(JSON.stringify([r.block, r.unitNumber]))
    const key = JSON.stringify([r.block.toLowerCase(), r.unitNumber.toLowerCase()])
    const issue =
      !r.block.trim() || !r.unitNumber.trim()
        ? "Missing label"
        : seen.has(key)
          ? "Duplicate"
          : !Number.isInteger(r.level) || r.level < -30 || r.level > 300
            ? "Check level"
            : u && r.level !== u.level
              ? "Floor mismatch"
              : ""
    seen.add(key)
    if (issue) invalid = true
    if (!u) created++
    return {
      ...r,
      id: u?.id || null,
      issue,
      status: u?.status || "Blocked",
      kind: "Block",
      floor: "Floor " + r.level,
      temp: "row" + i,
    }
  })
  const start = sheets.slice(0, page).reduce((n, s) => n + s.rows.length, 0)
  const model = mapped.map((m) => ({ ...m, id: m.temp }))
  const selected = model[start + active] || model[0]
  const submit = async () => {
    const result = await run(
      "projects/" + projectId + "/inventory/plan",
      {
        units: mapped.map(({ id, unitNumber, block, level, footprint,interior }) => ({
          interior,
          id,
          unitNumber,
          block,
          level,
          footprint,
        })),
      },
      "Plan linked to inventory",
    )
    if (result) {
      set([])
      go(0)
      draw(null)
      show(false)
      done(result.data.firstId)
    }
  }
  return (
    <section className="stack plan-upload" aria-label="Building plans">
      <div className="bar">
        <div className="actions">
          <h3>Building plans</h3>
          <small className="hidden xl:inline">
            PDF, DWG, DXF, IFC, PNG, JPG or WebP · Files stay on this device. Only reviewed outlines, rooms and unit
            labels are saved.
          </small>
        </div>
        <label
          className="primary"
          style={{ display: "inline-flex", whiteSpace: "nowrap", cursor: "pointer" }}
        >
          <FileUp size={16} style={{ width: 16 }} />
          {busy || "Upload plans"}
          <input
            hidden
            style={{ display: "none" }}
            disabled={!!busy || pending}
            type="file"
            multiple
            accept=".pdf,.dwg,.dxf,.ifc,.jpg,.jpeg,.png,.webp"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files || [])
              e.currentTarget.value = ""
              if (files.length) void upload(files)
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      {sheet && (
        <>
          <div className="actions">
            <select
              aria-label="Plan sheet"
              value={page}
              onChange={(e) => {
                go(+e.target.value)
                focus(0)
                show(false)
                draw(null)
              }}
            >
              {sheets.map((s, i) => (
                <option key={i} value={i}>
                  {s.name} · {s.rows.length} units
                </option>
              ))}
            </select>
            <button
              className="act"
              onClick={() => {
                set(sheets.filter((s) => s !== sheet))
                go(0)
                focus(0)
                draw(null)
                show(false)
              }}
            >
              Remove sheet
            </button>
            <button
              className="act"
              onClick={() => {
                set([])
                go(0)
                focus(0)
                draw(null)
                show(false)
              }}
            >
              Cancel
            </button>
          </div>
          <div className="split">
            <div>
              {preview && selected ? (
                <Suspense fallback="Building preview…">
                  <Viewer
                    units={model}
                    selected={selected}
                    visible={model.map((u) => u.id)}
                    interior={false}
                    pick={(id) => {
                      let n = Number(id.slice(3))
                      for (let i = 0; i < sheets.length; i++) {
                        if (n < sheets[i].rows.length) {
                          go(i)
                          focus(n)
                          break
                        }
                        n -= sheets[i].rows.length
                      }
                    }}
                  />
                </Suspense>
              ) : (
                <svg
                  viewBox="0 0 100 100"
                  style={{
                    width: "100%",
                    maxHeight: 530,
                    background: "#f6f8fc",
                    borderRadius: 14,
                    cursor: path ? "crosshair" : "default",
                  }}
                  onClick={(e) => {
                    if (!path) return
                    const m = e.currentTarget.getScreenCTM()
                    if (!m) return
                    const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
                    if (x >= 0 && x <= 100 && y >= 0 && y <= 100 && path.length < 96) draw([...path, [x, y]])
                  }}
                >
                  {sheet.image && (
                    <image href={sheet.image} width="100" height="100" preserveAspectRatio="xMinYMin meet" />
                  )}
                  {sheet.rows.map((r, i) => (
                    <g
                      key={i}
                      onClick={() => !path && focus(i)}
                      style={{ cursor: path ? "crosshair" : "pointer" }}
                    >
                      <polygon
                        points={r.footprint.join(" ")}
                        fill={active === i ? "#6366f14d" : "#14b89e36"}
                        stroke={active === i ? "#4940be" : "#098763"}
                        strokeWidth=".32"
                      />
                      {!sheet.image && (
                        <text x={r.footprint[0][0]} y={r.footprint[0][1]} fontSize="2">
                          {r.unitNumber}
                        </text>
                      )}
                    </g>
                  ))}
                  {path && (
                    <polyline points={path.join(" ")} stroke="#ea5815" strokeWidth=".36" fill="#ea581522" />
                  )}
                </svg>
              )}
              <div className="actions">
                {path ? (
                  <>
                    <button className="act" onClick={() => draw(null)}>
                      Cancel drawing
                    </button>
                    <button className="act" onClick={() => draw(path.slice(0, -1))}>
                      Undo
                    </button>
                    <button
                      className="primary"
                      disabled={path.length < 3}
                      onClick={() => {
                        focus(sheet.rows.length)
                        update([
                          ...sheet.rows,
                          { block: sheet.block, level: sheet.level, unitNumber: "", footprint: path },
                        ])
                        draw(null)
                      }}
                    >
                      Close outline
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="act"
                      onClick={() => {
                        show(false)
                        draw([])
                      }}
                    >
                      <PenTool size={14} />
                      Draw unit
                    </button>
                    <button className="act" disabled={!rows.length} onClick={() => show(!preview)}>
                      {preview ? "Show drawing" : "Preview 3D"}
                    </button>
                  </>
                )}
              </div>
              <small>
                {path
                  ? "Click around the boundary, then close the outline."
                  : "Check every label and outline. Sheets are scaled independently. Blocks are arranged side by side and heights are illustrative."}
              </small>
            </div>
            <div className="stack" style={{ minWidth: 0, alignContent: "start" }}>
              <h3>Review this sheet</h3>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 8 }}>
                <label>
                  Set all blocks
                  <input
                    placeholder="Tower A"
                    list="existing-blocks"
                    value={sheet.block}
                    onChange={(e) =>
                      change({
                        ...sheet,
                        block: e.target.value,
                        rows: sheet.rows.map((r) => ({ ...r, block: e.target.value })),
                      })
                    }
                  />
                </label>
                <datalist id="existing-blocks">
                  {[...new Set(units.map((u) => u.block))].map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </datalist>
                <label>
                  Set floor
                  <input
                    type="number"
                    value={sheet.level}
                    onChange={(e) =>
                      change({
                        ...sheet,
                        level: +e.target.value,
                        rows: sheet.rows.map((r) => ({ ...r, level: +e.target.value })),
                      })
                    }
                  />
                </label>
              </div>
              {sheet.rows.length > 0 && (
                <details>
                  <summary style={{ cursor: "pointer" }}>Repeat a typical floor</summary>
                  <p>Copies this floor up to the chosen level. Unit 101 becomes 201, 301 and so on.</p>
                  <div className="actions">
                    <input
                      aria-label="Last floor"
                      type="number"
                      placeholder="Last floor"
                      value={through}
                      onChange={(e) => until(e.target.value)}
                    />
                    <button
                      className="act"
                      onClick={() => {
                        try {
                          const copies = repeatSheet(sheet, Number(through))
                          set([...sheets, ...copies])
                          fail("")
                          until("")
                          show(true)
                        } catch (e) {
                          fail((e as Error).message)
                        }
                      }}
                    >
                      Copy floors
                    </button>
                  </div>
                </details>
              )}
              {!sheet.rows.length && (
                <p>No labelled unit outlines detected. Draw the unit boundaries or upload a clearer sheet.</p>
              )}
              <div style={{ maxHeight: 400, overflow: "auto" }}>
                {sheet.rows.map((r, i) => {
                  const m = mapped[start + i]
                  return (
                    <div
                      key={i}
                      onFocus={() => focus(i)}
                      style={{ padding: 7, borderRadius: 10, background: i === active ? "#edf1ff" : "white" }}
                    >
                      <div style={{ display: "grid", gridTemplateColumns: "1.3fr .8fr 1fr auto", gap: 4 }}>
                        {(["block", "level", "unitNumber"] as const).map((k) => (
                          <input
                            key={k}
                            style={{ minWidth: 0, width: "100%" }}
                            type={k === "level" ? "number" : "text"}
                            aria-label={k + " " + (i + 1)}
                            value={r[k]}
                            placeholder={k === "unitNumber" ? "Unit" : k}
                            onChange={(e) =>
                              update(
                                sheet.rows.map((a, j) =>
                                  j === i
                                    ? { ...a, [k]: k === "level" ? +e.target.value : e.target.value }
                                    : a,
                                ),
                              )
                            }
                          />
                        ))}
                        <button
                          className="act"
                          aria-label={"Exclude unit " + (i + 1)}
                          onClick={() => {
                            focus(0)
                            update(sheet.rows.filter((_, j) => j !== i))
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <small className={m.issue ? "warn" : ""}>
                        {m.issue || (m.id ? "Linked · " + m.status : "New · blocked")}{m.interior&&" · "+m.interior.rooms.length+" rooms"}
                      </small>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
          <div className="bar">
            <div>
              <b>
                {rows.length - created} linked · {created} new
              </b>
              <p>
                {invalid
                  ? "Resolve missing, duplicate or conflicting labels on all sheets."
                  : rows.length > 500
                    ? "Import at most 500 units at once."
                    : "Updates matched outlines and any detected interiors. New units stay blocked until released."}
              </p>
            </div>
            <button
              className="primary"
              disabled={pending || !!busy || !!path || invalid || !rows.length || rows.length > 500}
              onClick={submit}
            >
              <Check size={16} />
              Save reviewed plan
            </button>
          </div>
        </>
      )}
    </section>
  )
}
