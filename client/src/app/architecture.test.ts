import { expect, it } from "vitest"
import { architecture, lots } from "./architecture"

it("keeps plan geometry and owner IDs through a floor cut and status filter", () => {
  const source = [1, 2, 3].map((level) => ({
    id: String(level),
    kind: "Tower",
    block: "Tower A",
    unitNumber: level + "01",
    level,
    floor: String(level),
    status: level === 1 ? "Sold" : "Available",
    footprint: [
      [0, 0],
      [20, 0],
      [20, 30],
      [0, 30],
    ] as [number, number][],
  }))
  const units = lots(source, true)
  const site = architecture(units, units[1], new Set(["2"]), true)
  expect(site.shells).toHaveLength(2)
  expect(site.shells[0].userData.unit).toBeUndefined()
  expect(site.shells[1].userData.unit.id).toBe("2")
  expect(site.shells[1].position.y).toBeGreaterThan(0)
  expect(site.mesh.count).toBeGreaterThan(12)
  expect(new Set(site.mesh.userData.owners.map((u: any) => u?.id))).toEqual(new Set([undefined, "2"]))
  site.shells[0].geometry.computeBoundingBox()
  expect(site.shells[0].geometry.boundingBox!.max.x).toBe(20)
  expect(site.shells[0].geometry.boundingBox!.max.z).toBe(30)
})
