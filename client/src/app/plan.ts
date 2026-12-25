import type {Interior,Room} from "./interiors"
export type Point = [number, number]
export type Outline = {interior?:Interior; block: string; level: number; unitNumber: string; footprint: Point[] }
export type Sheet = {flatLabels?:string[];rooms?:Room[]; name: string; image?: string; rows: Outline[]; block: string; level: number }
export type Label = { text: string; x: number; y: number }
export function contains(p: Point[], x: number, y: number) {
  let inside = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [a, b] = p[i],
      [c, d] = p[j]
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside
  }
  return inside
}
export function header(text: string) {
  const block = text.match(/\b(tower|block|wing|building)\s*[-:]?\s*([A-Z0-9]{1,8})\b/i)
  const floor =
    text.match(/\b(?:floor|level|storey)\s*[:#]?\s*(-?\d{1,3})\b/i) ||
    text.match(/\b(\d{1,3})(?:st|nd|rd|th)?\s+floor\b/i)
  return {
    block: block
      ? block[1][0].toUpperCase() + block[1].slice(1).toLowerCase() + " " + block[2].toUpperCase()
      : "",
    level: floor ? Number(floor[1]) : 0,
  }
}
export function labelNumber(s: string) {
  return (
    s
      .trim()
      .match(
        /^(?:(?:unit|flat|apt|plot|shop|villa|apartment|office)\s*(?:no\.?)?\s*[:#-]?\s*)?([A-Z]{0,3}[-/]?\d{1,6}[A-Z]?)$/i,
      )?.[1] || ""
  )
}
export function identify(name: string, labels: Label[], polys: Point[][]): Sheet {
  const title = labels.map((l) => l.text).join(" | ") + " | " + name.replace(/_/g, " ")
  const defaults = header(title)
  const markers = labels.map((l) => ({ ...l, block: header(l.text).block })).filter((l) => l.block)
  const multi = new Set(markers.map((m) => m.block)).size > 1
  if (multi) defaults.block = ""
  const rows: Outline[] = []
  const numbers = labels.filter(l=>!/^([dw]|door|window)\s*[-.]?\d*$/i.test(l.text.trim())).map((l) => ({ ...l, text: labelNumber(l.text) })).filter((l) => l.text)
  for (const footprint of polys) {
    const matches = numbers.filter((l) => contains(footprint, l.x, l.y))
    if (matches.length !== 1) continue
    const unitNumber = matches[0].text
    const plain = unitNumber.match(/(\d{3,5})[A-Z]?$/i)
    const level =
      defaults.level ||
      (/\bground\b/i.test(name + " " + labels.map((l) => l.text).join(" "))
        ? 0
        : plain
          ? Math.floor(Number(plain[1]) / 100)
          : 0)
    const nearest = multi
      ? markers.reduce((best, m) => {
          const distance = (l: Label) => Math.hypot(l.x - matches[0].x, l.y - matches[0].y)
          return distance(m) < distance(best) ? m : best
        }).block
      : defaults.block
    rows.push({
      block: nearest,
      level,
      unitNumber,
      footprint: footprint.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]),
    })
  }
  return { name, ...defaults, rows }
}
// Follow the outer pixel edges, ignoring small internal islands such as text.
export function regions(rgba: Uint8ClampedArray, w: number, h: number) {
  const n = w * h,
    seen = new Uint8Array(n),
    queue = new Int32Array(n),
    polys: Point[][] = []
  for (let i = 0; i < n; i++) if (rgba[4 * i] + rgba[4 * i + 1] + rgba[4 * i + 2] < 495) seen[i] = 1
  const scale = 100 / Math.max(w, h)
  for (let start = 0; start < n; start++) {
    if (seen[start]) continue
    let head = 0,
      tail = 1,
      edge = false
    queue[0] = start
    seen[start] = 1
    while (head < tail) {
      const i = queue[head++],
        x = i % w
      if (x === 0 || x === w - 1 || i < w || i >= n - w) edge = true
      for (const k of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (k >= 0 && k < n && !seen[k]) {
          queue[tail++] = k
          seen[k] = 1
        }
    }
    if (edge || tail < n * 0.001 || tail > n * 0.94) continue
    let x = start % w,
      y = Math.floor(start / w),
      dir = 0
    const ring: Point[] = []
    const dx = [1, 0, -1, 0],
      dy = [0, 1, 0, -1]
    const free = (x: number, y: number) => {
      const i = (y * w + x) * 4
      return rgba[i] + rgba[i + 1] + rgba[i + 2] >= 495
    }
    for (let t = 0; t < 4 * tail; t++) {
      const prev = dir
      for (const d of [(dir + 3) % 4, dir, (dir + 1) % 4, (dir + 2) % 4]) {
        if (free(x - Number(d === 1 || d === 2), y - Number(d === 2 || d === 3))) {
          dir = d
          break
        }
      }
      if (!t || prev !== dir) ring.push([x * scale, y * scale])
      x += dx[dir]
      y += dy[dir]
      if (y * w + x === start) break
    }
    const reduced = simplify(ring)
    if (reduced.length >= 3) polys.push(reduced)
  }
  return polys
}
export function simplify(p: Point[]) {
  if (p.length < 4) return p
  let eps = 0.22
  for (;;) {
    const out: Point[] = []
    function split(i: number, j: number, depth: number) {
      const [x, y] = p[i],
        a = p[j][0] - x,
        b = p[j][1] - y
      let far = eps,
        idx = -1
      for (let k = i + 1; k < j; k++) {
        const u = p[k][0] - x,
          v = p[k][1] - y,
          s = Math.min(1, Math.max(0, (u * a + v * b) / (a * a + b * b || 1)))
        const dist = Math.hypot(u - s * a, v - s * b)
        if (dist > far) {
          far = dist
          idx = k
        }
      }
      if (idx < 0 || depth > 20) out.push(p[i])
      else {
        split(i, idx, depth + 1)
        split(idx, j, depth + 1)
      }
    }
    split(0, p.length - 1, 0)
    out.push(p[p.length - 1])
    if (out.length <= 96) return out
    eps *= 2
  }
}

export function repeatSheet(sheet: Sheet, last: number) {
  const base = sheet.rows[0]?.level
  if (
    !Number.isInteger(last) ||
    last <= base ||
    base < 0 ||
    last > 300 ||
    !sheet.rows.length ||
    sheet.rows.some((r) => r.level !== base || !new RegExp("^" + base + "[0-9]{2}$").test(r.unitNumber))
  )
    throw Error("Use one floor with numbers like 101, 102 and a higher final floor.")
  if ((last - base + 1) * sheet.rows.length > 500) throw Error("Choose fewer floors (500 units per import).")
  return Array.from({ length: last - base }, (_, i) => {
    const level = base + 1 + i
    return {
      ...sheet,
      name: sheet.name + " · Copy to " + level,
      level,
      rows: sheet.rows.map((r) => ({ ...r, level, unitNumber: String(level) + r.unitNumber.slice(-2) })),
    }
  })
}
