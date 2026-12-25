import { it, expect } from "vitest"
import { addRooms } from "./interiors"
import type { Sheet, Point } from "./plan"
const sheet = (): Sheet => ({ name: "Plan", block: "A", level: 8, rows: [] })
const rooms: Point[][] = [
  [
    [0, 0],
    [20, 0],
    [20, 20],
    [0, 20],
  ],
  [
    [20, 0],
    [40, 0],
    [40, 20],
    [20, 20],
  ],
]
it("keeps labelled openings distinct from inferred connections", () => {
  const s = addRooms(sheet(), rooms, [
    { text: "Flat 801", x: 3, y: 33 },
    { text: "Living room", x: 9, y: 9 },
    { text: "Kitchen", x: 31, y: 10 },
    { text: "W1", x: 10, y: 0 },
  ])
  expect(s.rows[0].unitNumber).toBe("801")
  const plan = s.rows[0].interior!.rooms
  expect(plan.map((r) => r.polygon)).toEqual(rooms)
  expect(plan[0].openings).toContainEqual({ kind: "window", edge: 0, at: 0.5, source: "label" })
  expect(plan[0].openings).toContainEqual({ kind: "door", edge: 1, at: 0.5, source: "suggested" })
  expect(plan[1].openings).toContainEqual({ kind: "door", edge: 3, at: 0.5, source: "suggested" })
})
it("does not create rooms without boundaries or labels", () => {
  expect(addRooms(sheet(), rooms, []).rooms).toBeUndefined()
  expect(addRooms(sheet(), [], [{ text: "Bed", x: 8, y: 8 }]).rooms).toBeUndefined()
})
