import { useState } from "react"
import { ArrowLeft, Armchair, DoorOpen, FileUp, Layers, Check } from "lucide-react"
import PropertyViewer from "./PropertyViewer"
import { useAction } from "./desk"
import type { Unit3D } from "./property-model"
import type { Sheet } from "./plan"
import type { Room } from "./interiors"
import { planOpenings } from "./interiors"

export default function UnitExplorer({
  unit,
  manage,
  back,
}: {
  unit: Unit3D
  manage: boolean
  back: () => void
}) {
  const [draft, edit] = useState<Room[] | null>(null),
    [chosen, choose] = useState(-1),
    [furnished, furnish] = useState(true),
    [tall, raise] = useState(false)
  const [sheets, setSheets] = useState<Sheet[]>([]),
    [page, select] = useState(0),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [glb, source] = useState(false)
  const { run, pending } = useAction()
  const rooms = draft || unit.interior?.rooms || []
  const active = rooms[chosen]
  const sheet = sheets[page]
  const asset =
    glb && unit.modelUrl
      ? { ...unit, interior: undefined }
      : rooms.length
        ? { ...unit, interior: { rooms } }
        : unit
  function previewSheet(s: Sheet) {
    const ids = s.flatLabels || []
    if (ids.length && !ids.some((id) => id.toLowerCase() === String(unit.unitNumber).toLowerCase()))
      throw Error("Unit number does not match. Select a sheet for flat " + unit.unitNumber + ".")
    const matching = s.rows.find(
      (r) => r.unitNumber === unit.unitNumber && (!r.block || r.block === unit.block),
    )?.interior?.rooms
    if (s.rows.length > 1 && !matching && s.rows.some((r) => r.interior))
      throw Error("Choose a sheet for this flat.")
    const next = matching || s.rooms || []
    if (next.length > 48) throw Error("Choose an individual flat plan with up to 48 rooms.")
    edit(next)
    choose(next.length ? 0 : -1)
    source(false)
    if (!next.length)
      fail("No enclosed rooms with readable labels. Use a clearer plan or draw rooms on the sheet.")
  }
  async function load(file: File) {
    wait(true)
    fail("")
    edit(null)
    trace(null)
    setSheets([])
    try {
      const { readPlan } = await import("./read-plan")
      const options = await readPlan(file)
      if (!options.length) throw Error("This file has no usable sheets.")
      setSheets(options)
      select(0)
      previewSheet(options[0])
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  function revise(room: Room) {
    edit(rooms.map((r, i) => (i === chosen ? room : r)))
  }
  const [drawing, trace] = useState<[number, number][] | null>(null)
  async function save() {
    if (
      await run(
        "units/" + unit.id,
        { interior: { rooms } },
        "Saved floor plan for " + unit.unitNumber,
        "patch",
      )
    ) {
      edit(null)
      setSheets([])
      fail("")
      trace(null)
    }
  }
  return (
    <div className="stack">
      <div className="bar unit-title">
        <button className="act" aria-label="Back to inventory" onClick={back}>
          <ArrowLeft size={15} />
          <span className="hidden sm:inline">Back to inventory</span>
        </button>
        <h3>
          {unit.block} · {unit.floor} · #{unit.unitNumber}
        </h3>
        {manage && (
          <>
            <button
              className="act"
              aria-label="Upload flat plan"
              disabled={busy || pending}
              onClick={(e) => e.currentTarget.parentElement!.querySelector("input")?.click()}
            >
              <FileUp size={16} />
              <span className="hidden sm:inline">{busy ? "Reading plan…" : "Upload flat plan"}</span>
            </button>
            <input
              type="file"
              aria-label="Flat plan file"
              style={{ display: "none" }}
              accept=".pdf,.dwg,.dxf,.ifc,.png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ""
                if (f) void load(f)
              }}
            />
          </>
        )}
      </div>
      {manage && (draft || sheets.length > 1) && (
        <div className="bar">
          {sheets.length > 1 && (
            <select
              aria-label="Flat plan sheet"
              value={page}
              onChange={(e) => {
                const i = +e.target.value
                select(i)
                trace(null)
                fail("")
                try {
                  previewSheet(sheets[i])
                } catch (err) {
                  edit([])
                  fail((err as Error).message)
                }
              }}
            >
              {sheets.map((s, i) => (
                <option key={i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {draft && (
            <>
              <button
                className="act"
                onClick={() => {
                  edit(null)
                  setSheets([])
                  trace(null)
                  fail("")
                  choose(-1)
                }}
              >
                Discard
              </button>
              <button
                className="primary"
                disabled={busy || pending || !rooms.length || !!drawing || rooms.some((r) => !r.name.trim())}
                onClick={save}
              >
                <Check size={15} />
                Save flat plan
              </button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      {sheet?.image && (
        <details open={!!drawing || !rooms.length}>
          <summary>Review drawing · {rooms.length} rooms</summary>
          <svg
            viewBox="0 0 100 100"
            style={{
              width: "100%",
              height: "min(54vh,550px)",
              background: "white",
              cursor: drawing ? "crosshair" : "pointer",
            }}
            onClick={(e) => {
              if (!drawing || drawing.length >= 96) return
              const m = e.currentTarget.getScreenCTM()
              if (!m) return
              const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
              if (x >= 0 && x <= 100 && y >= 0 && y <= 100) trace([...drawing, [x, y]])
            }}
          >
            <image href={sheet.image} width="100" height="100" preserveAspectRatio="xMinYMin meet" />
            {rooms.map((r, i) => (
              <polygon
                key={i}
                points={r.polygon.join(" ")}
                strokeWidth=".24"
                stroke="#247d76"
                fill={i === chosen ? "#78ccc988" : "#64aaa926"}
                onClick={() => !drawing && choose(i)}
              />
            ))}
            {drawing && (
              <polyline points={drawing.join(" ")} stroke="#c45613" strokeWidth=".32" fill="#feb46833" />
            )}
          </svg>
          {!drawing ? (
            <button className="act" onClick={() => trace([])}>
              Draw room
            </button>
          ) : (
            <div className="actions">
              <button className="act" onClick={() => trace(null)}>
                Cancel
              </button>
              <button className="act" onClick={() => trace(drawing.slice(0, -1))}>
                Undo corner
              </button>
              <button
                className="primary"
                disabled={drawing.length < 3 || rooms.length >= 48}
                onClick={() => {
                  edit([
                    ...rooms,
                    ...planOpenings([{ name: "Room " + (rooms.length + 1), polygon: drawing, openings: [] }]),
                  ])
                  trace(null)
                  choose(rooms.length)
                  fail("")
                }}
              >
                Finish room
              </button>
            </div>
          )}
        </details>
      )}
      {rooms.length > 0 && (
        <div className="actions unit-controls">
          {unit.modelUrl && (
            <button className="act" onClick={() => source(!glb)}>
              {glb ? "Room plan" : "Linked model"}
            </button>
          )}
          {!glb && (
            <>
              <button
                className="act"
                aria-label={furnished ? "Hide furniture" : "Show furniture"}
                aria-pressed={furnished}
                onClick={() => furnish(!furnished)}
              >
                <Armchair size={16} />
                <span className="hidden sm:inline">{furnished ? "Hide furniture" : "Show furniture"}</span>
              </button>
              <button
                className="act"
                aria-label={tall ? "Cutaway" : "Full walls"}
                aria-pressed={tall}
                onClick={() => raise(!tall)}
              >
                <Layers size={16} />
                <span className="hidden sm:inline">{tall ? "Cutaway" : "Full walls"}</span>
              </button>
              <select aria-label="Select room" value={chosen} onChange={(e) => choose(+e.target.value)}>
                <option value={-1}>All rooms</option>
                {rooms.map((r, i) => (
                  <option key={i} value={i}>
                    {r.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      )}
      <PropertyViewer
        units={[asset]}
        selected={asset}
        interior
        visible={[unit.id]}
        pick={() => {}}
        chosen={chosen}
        onRoom={choose}
        furnished={furnished}
        tall={tall}
      />
      {!glb && rooms.length > 0 ? (
        <>
          <small>
            {rooms.length} rooms ·{" "}
            {rooms.flatMap((r) => r.openings).filter((o) => o.source === "label").length} labelled openings.
            Furniture and unmarked openings are suggestions. Select any room to inspect it.
          </small>
          {active && (
            <div className="panel stack">
              <div className="bar">
                <h3>
                  <DoorOpen className="inline" size={17} /> {active.name}
                </h3>
                {manage && !draft && (
                  <button className="act" onClick={() => edit(rooms)}>
                    Edit room
                  </button>
                )}
              </div>
              {draft && manage ? (
                <>
                  <label>
                    Room name
                    <input
                      value={active.name}
                      maxLength={64}
                      onChange={(e) => revise({ ...active, name: e.target.value })}
                    />
                  </label>
                  <svg viewBox="0 0 100 100" className="w-full h-44" aria-label="Numbered room walls">
                    <polygon
                      points={active.polygon.join(" ")}
                      fill="#e2ece9"
                      stroke="#158878"
                      strokeWidth=".4"
                    />
                    {active.polygon.map(([x, y], i) => {
                      const b = active.polygon[(i + 1) % active.polygon.length]
                      return (
                        <text key={i} x={(x + b[0]) / 2} y={(y + b[1]) / 2} fontSize="5" textAnchor="middle">
                          {i + 1}
                        </text>
                      )
                    })}
                  </svg>
                  {active.openings.map((o, i) => {
                    const patch = (v: Partial<typeof o>) =>
                      revise({
                        ...active,
                        openings: active.openings.map((a, k) =>
                          i === k ? { ...a, ...v, source: "edited" } : a,
                        ),
                      })
                    return (
                      <div key={i} className="actions">
                        <select
                          aria-label="Opening"
                          value={o.kind}
                          onChange={(e) => patch({ kind: e.target.value as typeof o.kind })}
                        >
                          <option value="door">Door</option>
                          <option value="window">Window</option>
                        </select>
                        <select
                          aria-label="Wall"
                          value={o.edge}
                          onChange={(e) => patch({ edge: +e.target.value })}
                        >
                          {active.polygon.map((_, k) => (
                            <option
                              key={k}
                              disabled={active.openings.some((a) => a !== o && a.edge === k)}
                              value={k}
                            >
                              Wall {k + 1}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label="Position"
                          type="range"
                          style={{ width: 110 }}
                          min=".1"
                          max=".9"
                          step=".01"
                          value={o.at}
                          onChange={(e) => patch({ at: +e.target.value })}
                        />
                        <small>{o.source}</small>
                        <button
                          className="act"
                          onClick={() =>
                            revise({ ...active, openings: active.openings.filter((a) => a !== o) })
                          }
                        >
                          Remove
                        </button>
                      </div>
                    )
                  })}
                  <div className="bar">
                    <button
                      className="act"
                      disabled={active.openings.length >= Math.min(32, active.polygon.length)}
                      onClick={() =>
                        revise({
                          ...active,
                          openings: [
                            ...active.openings,
                            {
                              edge: active.polygon.findIndex(
                                (_, i) => !active.openings.some((o) => o.edge === i),
                              ),
                              kind: "door",
                              source: "edited",
                              at: 0.5,
                            },
                          ],
                        })
                      }
                    >
                      Add opening
                    </button>
                    <button
                      className="act"
                      onClick={() => {
                        edit(rooms.filter((_, i) => i !== chosen))
                        choose(-1)
                      }}
                    >
                      Exclude room
                    </button>
                  </div>
                </>
              ) : (
                <small>
                  {active.openings.map((o) => o.kind + " · " + o.source).join("  /  ") ||
                    "No openings marked"}
                </small>
              )}
            </div>
          )}
        </>
      ) : (
        !unit.modelUrl && (
          <small>
            Room details are missing.{" "}
            {manage
              ? "Upload a labelled drawing of this flat to generate its interior."
              : "Ask an inventory manager for this flat’s plan."}
          </small>
        )
      )}
    </div>
  )
}
