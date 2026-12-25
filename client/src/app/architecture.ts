import * as T from "three"
import { contains } from "./plan"
import type { Unit3D } from "./property-model"

const colors: Record<string, string> = {
  Available: "#19bf95",
  Reserved: "#6677ec",
  Booked: "#ffaf29",
  Sold: "#ee536a",
  Hold: "#a482ed",
  Blocked: "#838898",
}
const limestone = "#ebe6db",
  porcelain = "#faf9ef",
  iron = "#263b49",
  bronze = "#ae7950"
const glass = ["#487087", "#375970", "#81a4b2", "#50778a", "#344f65", "#62899a"]
type Lot = Unit3D & { footprint: [number, number][] }

// Derive a consistent layout only for projects without measured boundaries.
export function lots(units: Unit3D[], mapped: boolean): Lot[] {
  if (mapped) return units.filter((u): u is Lot => !!u.footprint?.length)
  const result: Lot[] = []
  for (const block of new Set(units.map((u) => u.block))) {
    const list = units.filter((u) => u.block === block)
    const floors = [...new Set(list.map((u) => u.level))].map((level) =>
      list
        .filter((u) => u.level === level)
        .sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, "en", { numeric: true })),
    )
    const width = Math.max(...floors.map((f) => f.length))
    const columns = width > 3 ? Math.ceil(width / 2) : width
    for (const floor of floors)
      floor.forEach((u, i) => {
        const x = (i % columns) * 29,
          z = Math.floor(i / columns) * 32
        result.push({
          ...u,
          footprint: [
            [x, z],
            [x + 29, z],
            [x + 29, z + 32],
            [x, z + 32],
          ],
        })
      })
  }
  return result
}

type Instance = {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  angle: number
  color: string
  unit?: Unit3D
}
function batch(group: T.Group, shape: T.BufferGeometry, items: Instance[], cast = true) {
  const mesh = new T.InstancedMesh(shape, new T.MeshStandardMaterial({ roughness: 0.68 }), items.length)
  const m = new T.Matrix4(),
    s = new T.Vector3()
  items.forEach((v, i) => {
    mesh.setMatrixAt(
      i,
      m
        .makeRotationY(v.angle)
        .scale(s.set(v.w, v.h, v.d))
        .setPosition(v.x, v.y, v.z),
    )
    mesh.setColorAt(i, new T.Color(v.color))
  })
  mesh.castShadow = cast
  mesh.receiveShadow = true
  mesh.userData.owners = items.map((i) => i.unit)
  group.add(mesh)
  return mesh
}

export function architecture(units: Lot[], selected: Unit3D, visible: Set<string>, cut: boolean) {
  const group = new T.Group()
  const details: Instance[] = [],
    grounds: Instance[] = [],
    trees: Instance[] = []
  const cube = (
    items: Instance[],
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    angle = 0,
    unit?: Unit3D,
  ) => {
    items.push({ x, y, z, w, h, d, color, angle, unit })
  }
  const baseLevel = Math.min(...units.map((u) => u.level))
  const widths = units
    .map((u) => Math.sqrt(Math.abs(T.ShapeUtils.area(u.footprint.map(([x, z]) => new T.Vector2(x, z))))))
    .sort((a, b) => a - b)
  // Use a typical apartment width of roughly three storeys. Drawings have no reliable vertical scale.
  const H = Math.max(1, widths[Math.floor(widths.length / 2)] * 0.34)
  const entrances: number[] = []
  let offset = 0,
    front = -Infinity,
    back = Infinity
  const shells: T.Mesh[] = []
  const dense = units.length > 180
  for (const block of new Set(units.map((u) => u.block))) {
    const list = units.filter((u) => u.block === block)
    const xs = list.flatMap((u) => u.footprint.map((p) => p[0])),
      zs = list.flatMap((u) => u.footprint.map((p) => p[1]))
    const left = Math.min(...xs),
      right = Math.max(...xs),
      near = Math.max(...zs),
      far = Math.min(...zs)
    const width = right - left,
      depth = near - far
    const top = Math.max(...list.map((u) => u.level))
    front = Math.max(front, near)
    back = Math.min(back, far)
    const ground = (x: number, y: number, z: number, w: number, h: number, d: number, c: string) =>
      cube(grounds, x, y, z, w, h, d, c)
    ground(
      offset + width / 2,
      -0.13 * H,
      far + depth / 2,
      width + H * 0.68,
      H * 0.26,
      depth + H * 0.68,
      "#d9d7ca",
    )
    // A forecourt and paired stone piers give each tower a separate entrance.
    const entry = offset + width / 2
    if (width > 2 * H && Math.min(...list.map((u) => u.level)) === baseLevel) {
      entrances.push(entry)
      ground(entry, 0.045 * H, near + 0.36 * H, 1.6 * H, 0.09 * H, 0.72 * H, limestone)
      ground(entry, 0.78 * H, near + 0.37 * H, 1.74 * H, 0.084 * H, 0.86 * H, iron)
      ground(entry, 0.84 * H, near + 0.37 * H, 1.76 * H, 0.048 * H, 0.87 * H, porcelain)
      for (const dx of [-0.61, 0.61]) {
        ground(entry + dx * H, 0.4 * H, near + 0.63 * H, 0.12 * H, 0.8 * H, 0.12 * H, bronze)
        ground(entry + dx * H, 0.42 * H, near + 0.7 * H, 0.075 * H, 0.78 * H, 0.04 * H, limestone)
      }
    }
    let core = false
    for (const u of list) {
      if (cut && u.level > selected.level) continue
      const enabled = visible.has(u.id)
      const owner = enabled ? u : undefined
      const tint = enabled ? colors[u.status] || "#96a4ae" : "#c4cbd1"
      const focus = u.id === selected.id
      const y = (u.level - baseLevel) * H
      const path = u.footprint.map(([x, z]) => new T.Vector2(offset + x - left, -z))
      const polygon = new T.Shape(path)
      const body = new T.Mesh(
        new T.ExtrudeGeometry(polygon, { depth: H * 0.99, bevelEnabled: false }).rotateX(-Math.PI / 2),
        new T.MeshStandardMaterial({ color: focus ? "#fff1ba" : tint }),
      )
      body.position.y = y
      body.userData.unit = owner
      body.castShadow = body.receiveShadow = true
      shells.push(body)
      group.add(body)
      const rooftop = u.level === top
      if (rooftop) {
        const roof = new T.Mesh(
          new T.ExtrudeGeometry(polygon, { depth: H * 0.065, bevelEnabled: false }).rotateX(-Math.PI / 2),
          new T.MeshStandardMaterial({ color: focus ? "#f8db88" : "#d6d5cc" }),
        )
        roof.position.y = y + H * 0.99
        roof.castShadow = roof.receiveShadow = true
        roof.userData.unit = owner
        group.add(roof)
        shells.push(roof)
        const rect = new T.Box2().setFromPoints(path)
        const center = rect.getCenter(new T.Vector2())
        const x = center.x,
          z = -center.y
        const onRoof = (dx: number, dz: number) =>
          contains(u.footprint, x - offset + left + dx * H, z + dz * H)
        if ([-0.69, 0.69].every((dx) => [-0.51, 0.51].every((dz) => onRoof(dx, dz)))) {
          const cap = (dx: number, dy: number, dz: number, w: number, h: number, d: number, col: string) =>
            cube(details, x + dx * H, y + dy * H, z + dz * H, w * H, h * H, d * H, col, 0, owner)
          if (!core) {
            cap(0, 1.34, 0, 1.18, 0.59, 0.78, limestone)
            cap(0, 1.67, 0, 1.26, 0.08, 0.87, porcelain)
            cap(0.24, 1.31, 0.4, 0.24, 0.51, 0.025, iron)
            for (let j = 0; j < 5; j++) cap(-0.25, 1.29 + j * 0.05, 0.4, 0.38, 0.024, 0.02, iron)
            core = true
          } else {
            cap(0, 1.12, 0, 1.21, 0.13, 0.74, limestone)
            for (let j = 0; j < 5; j++)
              for (const side of [-1, 1])
                cap((j - 2) * 0.23, 1.205, 0.17 * side, 0.21, 0.05, 0.32, side < 0 ? "#7094a6" : "#4b6b82")
          }
        }
      }
      const winding = T.ShapeUtils.isClockWise(path) ? -1 : 1
      for (let i = 0; i < path.length; i++) {
        const a = path[i],
          b = path[(i + 1) % path.length],
          len = a.distanceTo(b)
        if (len < 0.09 * H || details.length > 65000) continue
        const angle = Math.atan2(b.y - a.y, b.x - a.x)
        const cs = Math.cos(angle),
          sn = Math.sin(angle)
        const beam = (
          along: number,
          up: number,
          out: number,
          w: number,
          h: number,
          d: number,
          col: string,
        ) => {
          cube(
            details,
            (a.x + b.x) / 2 + along * cs + out * sn * winding,
            y + up * H,
            -(a.y + b.y) / 2 - along * sn + out * cs * winding,
            w,
            h * H,
            d * H,
            col,
            angle,
            owner,
          )
        }
        const horizontal = Math.abs(cs) > 0.65
        const terrace = horizontal && len > 1.4 * H
        beam(0, 0.05, 0, len, 0.1, 0.14, limestone)
        beam(0, 0.92, 0, len, 0.16, 0.09, focus ? "#ffdc79" : porcelain)
        beam(0, 0.19, 0.031, len, 0.2, 0.09, tint)
        if (rooftop) {
          beam(0, 1.11, 0, len, 0.15, 0.068, porcelain)
          beam(0, 1.065, 0.04, len, 0.038, 0.035, iron)
        }
        const bays = Math.max(1, Math.min(dense ? 4 : 9, Math.round(len / (0.68 * H))))
        const step = len / bays
        if (len < 0.36 * H || details.length > 65000) continue
        for (let j = 0; j < bays; j++) {
          const x = (j + 0.5) * step - len / 2
          const light = Math.abs(i * 7 + j * 13 + u.level * 5 + (u.unitNumber.charCodeAt(0) || 0)) % 37
          const pane = enabled
            ? light === 2 || light === 9
              ? "#f6ce87"
              : glass[light % glass.length]
            : "#abb9bf"
          beam(x, 0.565, 0.048, step * 0.98, 0.56, 0.035, pane)
          beam(x - step * 0.48, 0.56, 0.078, step * 0.068, 0.57, 0.058, iron)
          if (!dense) {
            beam(x, 0.56, 0.074, step * 0.029, 0.54, 0.03, "#aec1c4")
            beam(x, 0.735, 0.068, step * 0.95, 0.11, 0.01, enabled ? "#95b0b7" : "#c5cbcb")
            if (light % 5 === 0) beam(x + 0.26 * step, 0.54, 0.069, step * 0.38, 0.51, 0.024, "#dcd7c9")
          }
          if (j % 3 === 0)
            beam(x - step * 0.41, 0.49, 0.096, step * 0.18, 0.87, 0.16, j === 0 ? limestone : bronze)
        }
        if (terrace) {
          const bw = len * 0.62
          beam(0, 0.11, 0.19, bw, 0.076, 0.36, porcelain)
          beam(0, 0.29, 0.352, bw, 0.24, 0.04, focus ? "#ffe699" : tint)
          beam(0, 0.433, 0.352, bw, 0.032, 0.049, iron)
          for (const j of [-1, 1]) beam((j * bw) / 2, 0.29, 0.225, 0.045 * H, 0.31, 0.29, limestone)
        } else beam(0, 0.26, 0.09, len, 0.035, 0.12, porcelain)
        if (focus) {
          for (const j of [-1, 1]) beam((j * len) / 2, 0.53, 0.09, 0.065 * H, 1, 0.08, "#ffe492")
          beam(0, 0.06, 0.094, len, 0.085, 0.055, "#ffcc42")
        }
      }
    }
    offset += width + 2.1 * H
  }
  const end = offset - 2.1 * H
  const site = (x: number, y: number, z: number, w: number, h: number, d: number, c: string) =>
    cube(grounds, x, y * H, z, w, h * H, d, c)
  const terrace = front + H * 1.16,
    center = (front + back) / 2
  site(end / 2, -0.36, center, end + 3.5 * H, 0.28, front - back + 3.5 * H, "#91ab83")
  site(end / 2, -0.213, terrace, end + 3.5 * H, 0.055, H * 0.94, "#58626a")
  site(end / 2, -0.19, front + H * 0.51, end + 3.5 * H, 0.056, H * 0.3, "#dddace")
  for (let x = -H; x < end + 1.4 * H; x += H * 0.68)
    site(x, -0.18, terrace, 0.33 * H, 0.015, H * 0.023, "#efe8d2")
  for (const x of entrances) {
    for (let i = -3; i <= 3; i++)
      site(x + i * H * 0.1, -0.176, terrace, 0.053 * H, 0.015, 0.76 * H, "#f5f2e9")
  }
  for (const x of [end * 0.18, end * 0.7]) {
    site(x, -0.088, terrace + 0.22 * H, 0.61 * H, 0.176, 0.244 * H, "#e1e5df")
    site(x, 0.033, terrace + 0.22 * H, 0.37 * H, 0.103, 0.224 * H, iron)
    site(x, 0.092, terrace + 0.22 * H, 0.26 * H, 0.021, 0.212 * H, "#e6e8df")
  }
  const tree = (x: number, z: number, i: number) => {
    const f = (0.73 + 0.25 * Math.sin(i * 41)) * H
    site(x, 0.075, z, f * 0.065, 0.6, f * 0.068, "#805d47")
    for (let j = 0; j < 3; j++)
      cube(
        trees,
        x + Math.sin(j * 2.1) * f * 0.132,
        (0.44 + 0.13 * j) * f,
        z + Math.cos(j * 2.1) * f * 0.13,
        f * 0.26,
        f * 0.34,
        f * 0.26,
        ["#406e50", "#659055", "#93b966"][(i + j) % 3],
        i + j,
      )
  }
  let seed = 0
  for (let x = -H; x < end + 1.4 * H; x += H * 0.83) {
    tree(x, back - H * 0.94, seed++)
    if (entrances.every((v) => Math.abs(v - x) > H * 1.05)) tree(x, front + H * 0.38, seed++)
  }
  for (let z = back; z < front; z += H * 1.1) for (const x of [-H, end + H]) tree(x, z, seed++)
  const facade = batch(group, new T.BoxGeometry(), details)
  batch(group, new T.BoxGeometry(), grounds)
  batch(group, new T.DodecahedronGeometry(1, 0), trees)
  return { group, mesh: facade, parts: [] as { unit?: Unit3D }[], shells }
}
