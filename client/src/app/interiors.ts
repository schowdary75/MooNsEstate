import { contains, type Point, type Label, type Sheet } from "./plan"

export type Opening = {
  kind: "door" | "window"
  edge: number
  at: number
  source: "suggested" | "label" | "edited"
}
export type Room = { name: string; polygon: Point[]; openings: Opening[] }
export type Interior = { rooms: Room[] }
export function area(poly: Point[]) {
  return (
    Math.abs(
      poly.reduce((v, [x, y], i) => {
        const b = poly[(i + 1) % poly.length]
        return v + x * b[1] - y * b[0]
      }, 0),
    ) / 2
  )
}
export function bounds(poly: Point[]) {
  const xs = poly.map((p) => p[0]),
    ys = poly.map((p) => p[1])
  const x = Math.min(...xs),
    z = Math.min(...ys),
    w = Math.max(...xs) - x,
    d = Math.max(...ys) - z
  return { x, z, w, d, cx: x + w / 2, cz: z + d / 2 }
}
const roomPattern =
  /\b(?:bed(?:room)?|living|dining|study|lounge|kitchen|bath(?:room)?|toilet|wc|balcony|utility|foyer|entrance|office|hall|passage|guest|terrace|store|puja|pooja|lobby|laundry|dress(?:ing)?|pantry|family|closet|shower|corridor|studio|sitout)\b/i
const marker = /^(?:door|window|[dw])\s*[-.]?\d*$/i
export function addRooms(sheet: Sheet, polys: Point[][], labels: Label[]) {
  const rooms: Room[] = []
  const tags = labels.filter((l) => roomPattern.test(l.text) && l.text.length <= 64)
  const sorted = polys
    .filter((p) => p.length >= 3 && p.length <= 96 && area(p) > 1)
    .sort((a, b) => area(a) - area(b))
  for (const tag of tags) {
    const poly = sorted.find((p) => contains(p, tag.x, tag.y))
    if (!poly || rooms.some((r) => r.polygon === poly)) continue
    if (
      tags.some(
        (t) =>
          t !== tag &&
          contains(poly, t.x, t.y) &&
          sorted.some((p) => p !== poly && area(p) < area(poly) && contains(p, t.x, t.y)),
      )
    )
      continue
    rooms.push({ name: tag.text.trim(), polygon: poly, openings: [] })
  }
  if (!rooms.length) return sheet
  const ids = labels
    .map(
      (l) =>
        l.text
          .trim()
          .match(/^(?:flat|unit|apartment|apt)\s*(?:no\.?)?\s*[:#-]?\s*([a-z]{0,3}[-/]?\d+[a-z]?)$/i)?.[1],
    )
    .filter(Boolean)
  sheet.flatLabels = ids as string[]
  if (ids.length === 1 && !sheet.rows.length) {
    const { x, z, w, d } = bounds(rooms.flatMap((r) => r.polygon))
    sheet.rows.push({
      unitNumber: ids[0]!,
      block: sheet.block,
      level: sheet.level || Math.floor(Number(ids[0]!.match(/\d+/)?.[0]) / 100),
      footprint: [
        [x, z],
        [x + w, z],
        [x + w, z + d],
        [x, z + d],
      ],
    })
  }
  const openings = labels.filter((l) => marker.test(l.text.trim()))
  sheet.rooms = planOpenings(rooms, openings)
  for (const row of sheet.rows) {
    const inside =
      sheet.rows.length === 1 && ids.length === 1
        ? rooms
        : rooms.filter((r) => {
            const { cx, cz } = bounds(r.polygon)
            return contains(row.footprint, cx, cz)
          })
    if (inside.length && inside.length <= 48) row.interior = { rooms: planOpenings(inside, openings) }
  }
  return sheet
}

// Pair parallel, overlapping partition walls. Place a shared opening in both faces.
export function planOpenings(input: Room[], labels: Label[] = []) {
  const rooms = input.map((r) => ({ ...r, openings: [] as Opening[] }))
  if (!rooms.length || rooms.length > 48) return rooms
  const span = Math.sqrt(area(rooms[0].polygon)) || 1
  const edges = rooms.flatMap((room, i) =>
    room.polygon
      .map(([x, y], edge) => {
        const b = room.polygon[(edge + 1) % room.polygon.length],
          dx = b[0] - x,
          dy = b[1] - y,
          len = Math.hypot(dx, dy)
        return { room, i, edge, x, y, dx, dy, len, shared: false }
      })
      .filter((e) => e.len > span * 0.17),
  )
  type Edge = (typeof edges)[number]
  const project = (e: Edge, x: number, y: number) => ((x - e.x) * e.dx + (y - e.y) * e.dy) / (e.len * e.len)
  const distance = (e: Edge, x: number, y: number) => Math.abs((x - e.x) * e.dy - (y - e.y) * e.dx) / e.len
  function add(e: Edge, at: number, kind: Opening["kind"], source: Opening["source"]) {
    if (e.room.openings.length >= 24 || e.room.openings.some((o) => o.edge === e.edge)) return
    e.room.openings.push({ kind, edge: e.edge, at: Math.max(0.14, Math.min(0.86, at)), source })
  }
  for (const label of labels) {
    const e = edges
      .filter((a) => {
        const t = project(a, label.x, label.y)
        return t > 0.04 && t < 0.96 && distance(a, label.x, label.y) < span * 0.13
      })
      .sort((a, b) => distance(a, label.x, label.y) - distance(b, label.x, label.y))[0]
    if (e) add(e, project(e, label.x, label.y), /^w/i.test(label.text) ? "window" : "door", "label")
  }
  const parents = rooms.map((_, i) => i)
  function root(i: number): number {
    return parents[i] === i ? i : root(parents[i])
  }
  const pairs: { a: Edge; b: Edge; t: number; length: number }[] = []
  for (const a of edges)
    for (const b of edges) {
      if (
        a.i >= b.i ||
        Math.abs(a.dx * b.dy - b.dx * a.dy) > a.len * b.len * 0.03 ||
        distance(a, b.x, b.y) > span * 0.1
      )
        continue
      const s = project(a, b.x, b.y),
        e = project(a, b.x + b.dx, b.y + b.dy)
      const from = Math.max(0, Math.min(s, e)),
        to = Math.min(1, Math.max(s, e))
      if ((to - from) * a.len < span * 0.22) continue
      a.shared = b.shared = true
      pairs.push({ a, b, t: (from + to) / 2, length: (to - from) * a.len })
    }
  const explicit = (e: Edge) => e.room.openings.find((o) => o.edge === e.edge)
  const priority = (e: Edge) => (/hall|living|passage|foyer|corridor/i.test(e.room.name) ? 2 : 0)
  const weight = ({ a, b, length }: (typeof pairs)[number]) =>
    (explicit(a) || explicit(b) ? 10 : 0) + priority(a) + priority(b) + length / span
  for (const { a, b, t } of pairs.sort((a, b) => weight(b) - weight(a))) {
    const oa = explicit(a),
      ob = explicit(b)
    if ((root(a.i) === root(b.i) && !oa && !ob) || oa?.kind === "window" || ob?.kind === "window") continue
    const ta = oa?.at ?? (ob ? project(a, b.x + b.dx * ob.at, b.y + b.dy * ob.at) : t)
    const tb = project(b, a.x + a.dx * ta, a.y + a.dy * ta)
    if (ta < 0.08 || ta > 0.92 || tb < 0.08 || tb > 0.92) continue
    add(a, ta, "door", "suggested")
    add(b, tb, "door", "suggested")
    parents[root(a.i)] = root(b.i)
  }
  let entrance = false
  for (const room of [...rooms].sort(
    (a, b) => Number(/foyer|living|entry/i.test(b.name)) - Number(/foyer|living|entry/i.test(a.name)),
  )) {
    const exterior = edges.filter((e) => e.room === room && !e.shared).sort((a, b) => b.len - a.len)
    if (!entrance && exterior.length) {
      add(exterior.at(-1)!, 0.52, "door", "suggested")
      entrance = true
    }
    const window = exterior.find((e) => !explicit(e))
    if (window && !room.openings.some((o) => o.kind === "window")) add(window, 0.5, "window", "suggested")
  }
  return rooms
}
