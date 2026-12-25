import { it, expect } from "vitest"
import { buildProperty, type Unit3D } from "./property-model"
import { age, score, idPhone } from "./desk"

const units: Unit3D[] = [1, 2, 3].map((level) => ({
  id: "id" + level,
  kind: "Tower",
  block: "A",
  floor: "Floor " + level,
  level,
  unitNumber: level + "01",
  status: level === 1 ? "Sold" : "Available",
  bedrooms: 2,
}))
it("keeps sold properties in place, and limits picking to visible inventory and the cut plane", () => {
  const { parts } = buildProperty(units, units[1], false, new Set(["id2", "id3"]), true)
  expect([...new Set(parts.flatMap((p) => (p.unit ? [p.unit.id] : [])))]).toEqual(["id2"])
  expect(parts.some((p) => p.color === "#d3dce2")).toBe(true)
})
it("models a plot as land, without adding a dwelling", () => {
  const plot = { ...units[0], kind: "PlotLayout" }
  const view = buildProperty([plot], plot, true, new Set([plot.id]), false)
  expect(view.parts.length).toBeLessThan(15)
  expect(buildProperty([units[0]], units[0], true, new Set(), false).parts.length).toBeGreaterThan(80)
})
it("uses local day boundaries, normalizes suggestions and scores readiness", () => {
  expect(age({ createdDate: "2026-01-31T18:29:59Z" }, "Asia/Kolkata", Date.parse("2026-01-31T18:30:00Z"))).toBe(1)
  expect(idPhone("09876543210")).toEqual(idPhone("+91 98765 43210"))
  expect(score({ requirements: { interest: "Ready", budget: 100, days: 15, type: "Villa" } })).toBe(100)
})
