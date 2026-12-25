// @vitest-environment node
import { it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { CadDocument, DwgWriter, TextEntity, LwPolyline, XY, XYZ } from "@node-projects/acad-ts"
import { readDwg } from "./dwg"

it("decodes closed unit outlines and text from DWG model space", () => {
  const doc = new CadDocument()
  const label = new TextEntity("A-102")
  label.insertPoint = new XYZ(3, 4, 0)
  label.height = 1
  doc.entities!.add(label)
  const line = new LwPolyline([new XY(0, 0), new XY(10, 0), new XY(10, 9), new XY(0, 9)])
  line.isClosed = true
  doc.entities!.add(line)
  const entities = readDwg(new Uint8Array(DwgWriter.writeToBuffer(doc)).buffer)
  expect(entities).toContainEqual({ startPoint: { x: 3, y: 4 }, text: "A-102" })
  expect(entities).toContainEqual({
    shape: true,
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 9 },
      { x: 0, y: 9 },
    ],
  })
})
it("distributes the installed decoder's full MIT notice", () => {
  const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n").trim()
  const published = read("public/acad-ts-LICENSE.txt")
  expect(published).toContain("MIT License")
  expect(published).toBe(read("node_modules/@node-projects/acad-ts/LICENSE"))
})
