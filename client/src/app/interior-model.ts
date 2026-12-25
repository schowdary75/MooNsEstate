import * as T from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { area, bounds, type Room } from "./interiors"
import { contains } from "./plan"

const oak = "#b37a51",
  linen = "#f7f2df",
  ink = "#303e47",
  teal = "#468478",
  stone = "#e2d6bd",
  glass = "#95c7d8"
export function buildRooms(rooms: Room[], chosen: number, furnished: boolean, tall: boolean) {
  const group = new T.Group()
  const scale = Math.sqrt(rooms.reduce((n, r) => n + area(r.polygon), 0) / (rooms.length * 14))
  const offset = bounds(rooms.flatMap((r) => r.polygon))
  const materials = new Map<string, T.MeshStandardMaterial>()
  const material = (color: string) => {
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({
          color,
          roughness: 0.77,
          transparent: color === glass,
          opacity: color === glass ? 0.55 : 1,
        }),
      )
    return materials.get(color)!
  }
  const cube = new T.BoxGeometry()
  for (const [idx, room] of rooms.entries()) {
    const root = new T.Group()
    root.userData.room = idx
    group.add(root)
    const poly = room.polygon.map(
      ([x, z]) => [(x - offset.cx) / scale, (z - offset.cz) / scale] as [number, number],
    )
    const shape = new T.Shape(poly.map(([x, z]) => new T.Vector2(x, -z)))
    const wet = /bath|toilet|wc|shower/i.test(room.name)
    const kitchen = /kitchen|pantry/i.test(room.name)
    const bed = /bed|guest/i.test(room.name)
    const dining = /dining/i.test(room.name)
    const living = /living|hall|family|lounge|studio/i.test(room.name)
    const floor = new T.Mesh(
      new T.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false }).rotateX(-Math.PI / 2),
      material(
        idx === chosen ? "#ffe0a2" : wet ? "#c0d3ce" : kitchen ? "#e3ded3" : bed ? "#d6b28b" : "#e5c79f",
      ),
    )
    floor.position.y = -0.14
    floor.receiveShadow = true
    root.add(floor)
    const box = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      color: string,
      angle = 0,
      rounded = false,
    ) => {
      const m = new T.Mesh(
        rounded ? new RoundedBoxGeometry(w, h, d, 2, Math.min(0.075, h / 3)) : cube,
        material(color),
      )
      if (!rounded) m.scale.set(w, h, d)
      m.position.set(x, y, z)
      m.rotation.y = angle
      m.castShadow = color !== glass
      m.receiveShadow = true
      root.add(m)
    }
    const height = tall ? 2.65 : 1.16
    for (let i = 0; i < poly.length; i++) {
      const [x, z] = poly[i],
        [x2, z2] = poly[(i + 1) % poly.length]
      const len = Math.hypot(x2 - x, z2 - z)
      if (len < 0.01) continue
      const angle = Math.atan2(z - z2, x2 - x),
        c = Math.cos(angle),
        s = -Math.sin(angle)
      const section = (start: number, end: number, base: number, top: number, color: string, d = 0.105) => {
        if (end <= start || top <= base) return
        const mid = (start + end) / 2
        box(x + mid * c, (base + top) / 2, z + mid * s, end - start, top - base, d, color, angle)
      }
      const wall = (a: number, b: number) => {
        section(a, b, 0, height, linen)
        section(a, b, 0.01, 0.08, oak, 0.117)
        section(a, b, height, height + 0.035, idx === chosen ? teal : "#b5a38c", 0.117)
      }
      const o = room.openings.find((v) => v.edge === i)
      if (!o) {
        wall(0, len)
        continue
      }
      const center = len * o.at,
        w = Math.min(o.kind === "door" ? 0.88 : 1.7, len * 0.72, 2 * Math.min(center, len - center))
      const a = center - w / 2,
        b = center + w / 2
      wall(0, a)
      wall(b, len)
      if (o.kind === "window") {
        const low = tall ? 0.8 : 0.36,
          high = tall ? 2.15 : height
        section(a, b, 0, low, linen)
        section(a, b, high, height, linen)
        section(a, b, low, high, glass, 0.026)
        for (const k of [a, center, b]) section(k - 0.025, k + 0.025, low, high, ink, 0.068)
        section(a, b, low - 0.035, low + 0.035, ink, 0.14)
        section(a, b, high - 0.04, high, ink, 0.09)
      } else {
        const high = Math.min(2.12, height)
        for (const k of [a, b]) section(k - 0.035, k + 0.035, 0, high, oak, 0.145)
        section(a, b, high, height, linen)
        const theta = angle + (T.ShapeUtils.isClockWise(shape.getPoints()) ? -1 : 1) * 1.12
        const doorHeight = tall ? 2.07 : 0.72
        box(
          x + a * c + Math.cos(theta) * w * 0.48,
          doorHeight / 2,
          z + a * s - Math.sin(theta) * w * 0.48,
          w * 0.94,
          doorHeight,
          0.048,
          oak,
          theta,
        )
        box(
          x + a * c + Math.cos(theta) * w * 0.83,
          doorHeight * 0.51,
          z + a * s - Math.sin(theta) * w * 0.83,
          0.055,
          0.055,
          0.12,
          ink,
          theta,
        )
      }
    }
    if (!furnished) continue
    // Keep suggestions inside an inscribed rectangle even for L-shaped rooms.
    const { cx, cz, w, d } = bounds(poly)
    let fit = 1
    while (
      fit > 0.3 &&
      [-1, 0, 1].some((i) =>
        [-1, 0, 1].some((j) => !contains(poly, cx + w * 0.41 * i * fit, cz + d * 0.41 * j * fit)),
      )
    )
      fit -= 0.1
    if (fit <= 0.3) continue
    const k = (Math.min(w, d) * fit) / 3.6
    const put = (
      x: number,
      y: number,
      z: number,
      a: number,
      b: number,
      c: number,
      color: string,
      soft = false,
    ) => box(cx + x * k, y * k, cz + z * k, a * k, b * k, c * k, color, 0, soft)
    if (bed) {
      put(0, 0.018, 0.08, 2.44, 0.03, 2.55, "#a47a5b")
      put(0, 0.18, -0.15, 1.86, 0.32, 2.22, oak)
      put(0, 0.42, -0.15, 1.84, 0.23, 2.2, linen, true)
      put(0, 0.6, -1.3, 1.95, 1.18, 0.1, ink)
      put(0, 0.565, 0.19, 1.87, 0.13, 1.51, idx % 2 ? teal : "#c37f59", true)
      put(0, 0.65, 0.63, 1.87, 0.05, 0.35, "#e4d6bd")
      for (const side of [-1, 1]) {
        put(side * 0.47, 0.62, -0.89, 0.77, 0.18, 0.46, "#fffcef", true)
        put(side * 1.2, 0.25, -1, 0.4, 0.5, 0.43, oak)
        put(side * 1.2, 0.63, -1, 0.21, 0.23, 0.21, linen, true)
      }
    } else if (kitchen) {
      put(0, 0.4, -1, 2.7, 0.8, 0.63, teal)
      put(-1, 0.4, 0.27, 0.63, 0.8, 1.92, teal)
      put(0, 0.86, -1, 2.77, 0.09, 0.69, stone)
      put(-1, 0.86, 0.25, 0.68, 0.09, 1.86, stone)
      put(0.68, 0.92, -1, 0.64, 0.035, 0.43, ink)
      put(-1, 0.92, 0.29, 0.46, 0.035, 0.63, "#8fa2a4")
      put(0.54, 0.43, 0.26, 1.34, 0.86, 0.63, oak)
      put(0.54, 0.88, 0.26, 1.42, 0.07, 0.72, linen)
    } else if (wet) {
      put(-0.87, 0.24, 0, 0.79, 0.48, 2.33, linen, true)
      put(-0.87, 0.46, 0, 0.61, 0.09, 2, "#9cc4ca", true)
      put(0.65, 0.38, -1, 1.24, 0.76, 0.57, oak)
      put(0.65, 0.81, -1, 1.26, 0.1, 0.59, linen)
      put(0.65, 0.24, 0.65, 0.62, 0.48, 0.85, "#fffdf5", true)
    } else if (dining || /office|study/i.test(room.name)) {
      put(0, 0.35, 0, 0.51, 0.7, 0.51, ink)
      put(0, 0.74, 0, 1.86, 0.09, 0.97, oak, true)
      for (const side of [-1, 1])
        for (const j of [-0.54, 0.54]) {
          put(j, 0.24, side * 0.88, 0.45, 0.48, 0.48, teal, true)
          put(j, 0.62, side * 1.1, 0.45, 0.48, 0.08, teal, true)
        }
    } else if (living) {
      put(0, 0.02, 0, 2.65, 0.04, 2.1, "#e8dfca")
      put(0, 0.23, -0.88, 2.54, 0.46, 0.9, teal, true)
      put(0, 0.65, -1.24, 2.54, 0.8, 0.24, teal, true)
      for (let j = -1; j < 2; j++) put(j * 0.78, 0.5, -0.8, 0.75, 0.18, 0.66, "#87b4a2", true)
      put(-0.91, 0.26, -0.12, 0.72, 0.52, 0.98, teal, true)
      put(0.36, 0.24, 0.09, 0.94, 0.47, 0.55, oak, true)
      put(0.36, 0.49, 0.09, 0.98, 0.05, 0.59, linen)
      put(0, 0.25, 1.22, 1.91, 0.5, 0.32, oak)
      put(0, 0.92, 1.28, 1.48, 0.83, 0.07, ink)
    } else if (/balcony|terrace/i.test(room.name)) {
      for (const j of [-1, 0, 1]) {
        put(j, 0.17, 0, 0.4, 0.34, 0.4, oak)
        put(j, 0.57, 0, 0.6, 0.63, 0.6, "#6a9465", true)
      }
    }
  }
  return { group, mesh: group, parts: [] as { unit?: never }[] }
}
