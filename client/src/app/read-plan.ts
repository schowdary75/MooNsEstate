import { header, identify, regions, simplify, type Label, type Point, type Sheet } from "./plan"

import {addRooms,planOpenings} from "./interiors"
const base = location.origin + "/plan-assets"
async function scan(canvas: HTMLCanvasElement) {
  const { createWorker } = await import("tesseract.js")
  const worker = await createWorker("eng", 1, {
    workerPath: base + "/worker.min.js",
    corePath: base + "/tesseract-core-lstm.wasm.js",
    langPath: base,
    workerBlobURL: false,
  })
  try {
    await worker.setParameters({ tessedit_pageseg_mode: "11" as any })
    // Remove long horizontal and vertical rules that OCR can mistake for a table.
    const ctx = surface(canvas.width, canvas.height)
    ctx.drawImage(canvas, 0, 0)
    const { width: w, height: h } = canvas
    const pixels = ctx.getImageData(0, 0, w, h)
    const ink = pixels.data
    for (const [n, m, s, t] of [
      [w, h, 1, w],
      [h, w, w, 1],
    ]) {
      for (let j = 0; j < m; j++) {
        let start = 0
        for (let i = 0; i <= n; i++) {
          const k = (j * t + i * s) * 4
          if (i < n && ink[k] < 175) continue
          if (i - start > Math.max(w, h) * 0.064)
            for (let v = start; v < i; v++) {
              const u = (j * t + v * s) * 4
              ink[u] = ink[u + 1] = ink[u + 2] = 255
            }
          start = i + 1
        }
      }
    }
    ctx.putImageData(pixels, 0, 0)
    const { data } = await worker.recognize(ctx.canvas, {}, { blocks: true })
    return (data.blocks || []).flatMap((b) =>
      b.paragraphs.flatMap((p) =>
        p.lines.flatMap((l) =>
          (/^(?:tower|building|block|floor|level|wing|unit|flat|apt|plot|office|shop)\s/i.test(l.text.trim())
            ? [l]
            : l.words
          ).map(({ text, bbox: b }) => ({ text: text.trim(), x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 })),
        ),
      ),
    )
  } finally {
    await worker.terminate()
  }
}
function surface(w: number, h: number) {
  const c = document.createElement("canvas")
  c.width = Math.ceil(w)
  c.height = Math.ceil(h)
  const ctx = c.getContext("2d", { willReadFrequently: true })!
  ctx.fillStyle = "white"
  ctx.fillRect(0, 0, w, h)
  return ctx
}
async function raster(name: string, ctx: CanvasRenderingContext2D, labels: Label[]) {
  const { width: w, height: h } = ctx.canvas
  const scale = 100 / Math.max(w, h)
  const shapes = regions(ctx.getImageData(0, 0, w, h).data, w, h)
  const detect=(items:Label[])=>{
 const texts=items.map(l=>({...l,x:l.x*scale,y:l.y*scale}))
 return addRooms(identify(name,texts,shapes),shapes,texts)
 }
 let sheet=detect(labels)
 if(!sheet.rows.length&&!sheet.rooms?.length&&shapes.length)sheet=detect(await scan(ctx.canvas))
 sheet.image = ctx.canvas.toDataURL("image/jpeg", 0.88)
  return sheet
}
async function pdf(file: File) {
  const pdfjs = await import("pdfjs-dist")
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), maxImageSize: 25000000 })
  try {
    const doc = await task.promise
    if (doc.numPages > 32) throw Error("Split the PDF into sets of up to 32 sheets.")
    const sheets: Sheet[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        v = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 1800 / Math.max(v.width, v.height) })
      const ctx = surface(viewport.width, viewport.height)
      await page.render({ canvas: ctx.canvas, viewport }).promise
      const labels: Label[] = []
      for (const t of (await page.getTextContent()).items) {
        if (!("str" in t) || !t.str.trim()) continue
        const [x, y] = viewport.convertToViewportPoint(
          t.transform[4] + t.width / 2,
          t.transform[5] + t.height / 2,
        )
        labels.push({ x, y, text: t.str.trim() })
      }
      sheets.push(await raster(file.name + " · " + i, ctx, labels))
      page.cleanup()
    }
    return sheets
  } finally {
    await task.destroy()
  }
}
function scaleToSheet(points: Point[]) {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const [a, c] of points) {
    x = Math.min(x, a)
    y = Math.min(y, c)
    r = Math.max(r, a)
    b = Math.max(b, c)
  }
  if (!Number.isFinite(x) || !(r > x && b > y)) throw Error("No usable plan geometry found.")
  const k = 94 / Math.max(r - x, b - y)
  return ([u, v]: Point): Point => [3 + (u - x) * k, 3 + (v - y) * k]
}
async function cad(file: File) {
  let entities: any[]
  if (/\.dxf$/i.test(file.name)) {
    const { default: Parser } = await import("dxf-parser")
    entities = new Parser().parseSync(await file.text())?.entities || []
  } else {
    const bytes = await file.arrayBuffer()
    const worker = new Worker(new URL("./dwg.worker.ts", import.meta.url), { type: "module" })
    let timeout: number | undefined
    try {
      entities = await new Promise<import("./dwg").DrawingEntity[]>((resolve, reject) => {
        const fail = () => reject(new Error("Cannot decode this DWG. Export model space to DXF."))
        worker.onmessage = ({ data }) => (Array.isArray(data) ? resolve(data) : fail())
        worker.onerror = fail
        timeout = window.setTimeout(fail, 45000)
        worker.postMessage(bytes, [bytes])
      })
    } finally {
      clearTimeout(timeout)
      worker.terminate()
    }
  }
  const lines: Point[][] = [],
    closed: Point[][] = [],
    labels: Label[] = []
  for (const e of entities) {
    const a = e.startPoint || e.insertionPoint || e.position
    if (a && e.text) labels.push({ text: String(e.text).replace(/\\P/g, " ").trim(), x: a.x, y: -a.y })
    const pts = e.vertices || (e.startPoint && e.endPoint && !e.text ? [e.startPoint, e.endPoint] : [])
    if (pts.length < 2) continue
    const p: Point[] = pts.map((v: any) => [v.x, -v.y])
    if (!p.every(([x, y]) => Number.isFinite(x + y))) continue
    const same = p[0][0] === p.at(-1)![0] && p[0][1] === p.at(-1)![1]
    if (same) p.pop()
    lines.push(p)
    if (p.length > 2 && (same || e.shape || e.flag & 1 || e.flag & 512)) closed.push(p)
  }
  const norm = scaleToSheet(lines.flat())
  const ctx = surface(1600, 1600)
  ctx.scale(16, 16)
  ctx.lineWidth = 0.12
  ctx.fillStyle = "#24344a"
  ctx.font = "1.2px sans-serif"
  const loops = new Set(closed)
  for (const l of lines) {
    ctx.beginPath()
    for (const pt of l) ctx.lineTo(...norm(pt))
    if (loops.has(l)) ctx.closePath()
    ctx.stroke()
  }
  const texts = labels.map((l) => {
    const [x, y] = norm([l.x, l.y])
    return { x, y, text: l.text }
  })
  const polygons = closed.map((p) => simplify(p.map(norm)))
  const s = identify(file.name, texts, polygons)
  if (!s.rows.length)
    s.rows = identify(file.name, texts, regions(ctx.getImageData(0, 0, 1600, 1600).data, 1600, 1600)).rows
  for (const l of texts) ctx.fillText(l.text, l.x, l.y)
  return [{ ...addRooms(s,polygons.length?polygons:regions(ctx.getImageData(0,0,1600,1600).data,1600,1600),texts), image: ctx.canvas.toDataURL() }]
}
export async function readPlan(file: File): Promise<Sheet[]> {
  if (file.size > 60000000) throw Error("Use plans smaller than 60 MB.")
  if (/\.pdf$/i.test(file.name)) return pdf(file)
  if (/\.(dwg|dxf)$/i.test(file.name)) return cad(file)
  if (/\.ifc$/i.test(file.name)) return ifc(file)
  if (!/\.(jpe?g|png|webp)$/i.test(file.name)) throw Error("Unsupported file type.")
  const img = await createImageBitmap(file)
  const k = 1800 / Math.max(img.width, img.height),
    ctx = surface(img.width * k, img.height * k)
  ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height)
  img.close()
  return [await raster(file.name, ctx, [])]
}

async function ifc(file: File) {
  const w = await import("web-ifc")
  const api = new w.IfcAPI()
  await api.Init((f) => base + "/" + f, true)
  const id = api.OpenModel(new Uint8Array(await file.arrayBuffer()), { COORDINATE_TO_ORIGIN: true })
  if (id < 0) throw Error("Invalid IFC model.")
  try {
    const parent = new Map<number, number>()
    const ids = (type: number) => {
      const v = api.GetLineIDsWithType(id, type)
      return Array.from({ length: v.size() }, (_, i) => v.get(i))
    }
    for (const key of [...ids(w.IFCRELAGGREGATES), ...ids(w.IFCRELCONTAINEDINSPATIALSTRUCTURE)]) {
      const r = api.GetLine(id, key)
      for (const obj of r.RelatedObjects || r.RelatedElements || [])
        parent.set(obj.value, (r.RelatingObject || r.RelatingStructure)?.value)
    }
    const floors = ids(w.IFCBUILDINGSTOREY)
      .map((key) => api.GetLine(id, key))
      .sort((a, b) => a.Elevation?.value - b.Elevation?.value)
    const sheets = new Map<string, Sheet>()
    for (const key of ids(w.IFCSPACE)) {
      const space = api.GetLine(id, key)
      let storey: any,
        building: any,
        cur = key
      for (let i = 0; i < 12 && parent.has(cur); i++) {
        cur = parent.get(cur)!
        const line = api.GetLine(id, cur)
        if (line.type === w.IFCBUILDINGSTOREY) storey = line
        if (line.type === w.IFCBUILDING) building = line
      }
      const block = building?.Name?.value || header(file.name).block
      const floor = String(storey?.Name?.value || "")
      const level = Number(
        floor.match(/-?\d+/)?.[0] ??
          Math.max(
            0,
            floors
              .filter((f) => parent.get(f.expressID) === parent.get(storey?.expressID))
              .findIndex((f) => f.expressID === storey?.expressID),
          ),
      )
      const name = block + " · " + (floor || "Floor " + level)
      const mesh = api.GetFlatMesh(id, key)
      const points: Point[] = []
      for (let i = 0; i < mesh.geometries.size(); i++) {
        const g = mesh.geometries.get(i),
          m = g.flatTransformation,
          geo = api.GetGeometry(id, g.geometryExpressID)
        const data = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize())
        for (let j = 0; j < data.length; j += 6) {
          const x = data[j],
            y = data[j + 1],
            z = data[j + 2]
          points.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[2] * x + m[6] * y + m[10] * z + m[14]])
        }
        geo.delete()
      }
      if (points.length < 3) continue
      const sheet = sheets.get(name) || { name, block, level, rows: [] }
      const footprint = hull(points)
      if (footprint.length < 3) continue
      sheet.rows.push({
        block,
        level,
        unitNumber: String(space.Name?.value || space.LongName?.value || ""),
        footprint,
      })
      sheets.set(name, sheet)
    }
    const all = [...sheets.values()]
    if (!all.length) throw Error("This IFC needs represented IfcSpace volumes for units.")
    const norm = scaleToSheet(all.flatMap((s) => s.rows.flatMap((r) => r.footprint)))
    for (const sheet of all) for (const row of sheet.rows) row.footprint = simplify(row.footprint.map(norm))
    for(const sheet of all)sheet.rooms=planOpenings(sheet.rows.map(row=>({name:row.unitNumber,polygon:row.footprint,openings:[]})))
    return all
  } finally {
    api.CloseModel(id)
  }
}
// IFC volumes may include slopes and furniture recesses. Show an envelope for review.
function hull(points: Point[]) {
  const half = (pts: Point[]) => {
    const q: Point[] = []
    for (const p of pts) {
      while (q.length >= 2) {
        const a = q.at(-2)!,
          b = q.at(-1)!
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0])) break
        q.pop()
      }
      q.push(p)
    }
    q.pop()
    return q
  }
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  return [...half(points), ...half(points.reverse())]
}
