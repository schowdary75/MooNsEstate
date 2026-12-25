import { expect, it } from "vitest"
import { regions, identify, repeatSheet, type Point } from "./plan"
import { buildFromPlan } from "./property-model"
import { Mesh } from "three"
it("traces labelled closed spaces, ignores exterior ink and retains a concave corner", () => {
  const pixels = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 10; y < 70; y++)
    for (let x = 20; x < (y < 40 ? 50 : 75); x++) pixels.fill(255, (100 * y + x) * 4, (100 * y + x + 1) * 4)
  const paths = regions(pixels, 100, 100)
  expect(paths).toHaveLength(1)
  expect(paths[0]).toHaveLength(6)
  const sheet = identify("Tower A.pdf", [{ text: "Flat 101", x: 32, y: 20 }], paths)
  expect(sheet.rows[0]).toMatchObject({ block: "Tower A", level: 1, unitNumber: "101" })
  expect(repeatSheet(sheet, 3).map((s) => s.rows[0].unitNumber)).toEqual(["201", "301"])
  expect(() => repeatSheet(sheet, 350)).toThrow()
})
it("does not map ambiguous spaces", () => {
  expect(
    identify(
      "Block A",
      [
        { text: "101", x: 1, y: 1 },
        { text: "102", x: 2, y: 2 },
      ],
      [
        [
          [0, 0],
          [5, 0],
          [5, 5],
          [0, 5],
        ],
      ],
    ).rows,
  ).toHaveLength(0)
})
it("renders selectable plan geometry across towers and floors from current statuses", () => {
  const footprint: Point[] = [
    [0, 0],
    [15, 0],
    [15, 7],
    [0, 7],
  ]
  const units = ["Available", "Reserved", "Sold"].map((status, i) => ({
    id: String(i),
    level: i === 1 ? 2 : 1,
    block: i === 2 ? "B" : "A",
    unitNumber: String(i),
    floor: "Level",
    kind: "Tower",
    footprint,
    status,
  }))
  const { group } = buildFromPlan(units, units[0], false, new Set(["0", "1", "2"]), true)
  expect(group.children.map((c) => c.userData.unit.id)).toEqual(["0", "2"])
  expect((group.children[1] as Mesh).geometry.attributes.position.count).toBeGreaterThan(10)
  expect((group.children[1] as Mesh<any, any>).material.color.getHexString()).toBe("e0677f")
})

it("uses local tower headings for repeated numbers on the same plan", () => {
  const s = identify(
    "site.pdf",
    [
      { text: "Tower A", x: 5, y: 0 },
      { text: "Tower B", x: 55, y: 0 },
      { text: "101", x: 5, y: 6 },
      { text: "101", x: 55, y: 6 },
    ],
    [
      [
        [0, 2],
        [10, 2],
        [10, 9],
        [0, 9],
      ],
      [
        [50, 2],
        [60, 2],
        [60, 9],
        [50, 9],
      ],
    ],
  )
  expect(s.rows.map((r) => r.block)).toEqual(["Tower A", "Tower B"])
})
