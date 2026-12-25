import { z } from "zod"
import prisma from "../../db/prisma.js"
import type { AuthRequest } from "../auth.js"
import type { Response } from "express"

const coord = z.number().min(0).max(100)
const name = z
  .string()
  .trim()
  .min(1)
  .max(96)
  .regex(/^[^\u0000-\u001f]+$/)
export const interiorSchema = z
  .object({
    rooms: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(64),
            polygon: z
              .array(z.tuple([coord, coord]))
              .min(3)
              .max(96)
              .refine(
                (p) =>
                  Math.abs(
                    p.reduce((a, [x, y], i) => {
                      const q = p[(i + 1) % p.length]!
                      return a + x * q[1] - y * q[0]
                    }, 0),
                  ) > 0.01,
              ),
            openings: z
              .array(
                z
                  .object({
                    edge: z.number().int().min(0).max(95),
                    at: z.number().min(0).max(1),
                    kind: z.enum(["door", "window"]),
                    source: z.enum(["label", "suggested", "edited"]),
                  })
                  .strict(),
              )
              .max(32),
          })
          .strict()
          .refine((r) => r.openings.every((o) => o.edge < r.polygon.length)),
      )
      .min(1)
      .max(48),
  })
  .strict()
const schema = z
  .object({
    units: z
      .array(
        z
          .object({
            block: name,
            level: z.number().int().min(-30).max(300),
            unitNumber: name,
            id: z.string().min(1).max(191).nullable(),
            interior: interiorSchema.optional(),
            footprint: z
              .array(z.tuple([coord, coord]))
              .min(3)
              .max(96)
              .refine(
                (p) =>
                  Math.abs(
                    p.reduce((n, [x, y], i) => {
                      const b = p[(i + 1) % p.length]!
                      return n + x * b[1] - y * b[0]
                    }, 0),
                  ) > 0.0001,
                "Empty outline",
              ),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict()
const conflict = () =>
  Object.assign(
    new Error("Inventory changed or a unit number is ambiguous. Refresh and review the mapping."),
    { status: 409 },
  )
export async function importPlan(req: AuthRequest, res: Response) {
  const { units } = schema.parse(req.body)
  const { organizationId, userId } = req.auth!
  const projectId = String(req.params.projectId)
  const result = await prisma.$transaction(
    async (tx) => {
      const project = await tx.realEstateProject.findFirst({ where: { id: projectId, organizationId } })
      if (!project) throw Object.assign(new Error("Project not found"), { status: 404 })
      let created = 0,
        firstId = ""
      const seen = new Set<string>()
      const blocks = new Map<string, string>(),
        floors = new Map<string, string>()
      for (const u of units) {
        let structureId = blocks.get(u.block)
        if (!structureId) {
          const structure = await tx.inventoryStructure.upsert({
            where: { projectId_name: { projectId, name: u.block } },
            update: {},
            create: { organizationId, projectId, name: u.block, kind: "Block" },
          })
          if (structure.organizationId !== organizationId || structure.name !== u.block || !structure.active)
            throw conflict()
          structureId = structure.id
          blocks.set(u.block, structureId)
        }
        const key = structureId + ":" + u.unitNumber.toLowerCase()
        if (seen.has(key)) throw conflict()
        seen.add(key)
        const existing = await tx.inventoryUnit.findUnique({
          where: { structureId_unitNumber: { structureId, unitNumber: u.unitNumber } },
        })
        if (existing) {
          if (
            existing.id !== u.id ||
            existing.organizationId !== organizationId ||
            existing.unitNumber !== u.unitNumber
          )
            throw conflict()
          const floor = existing.levelId
            ? await tx.inventoryLevel.findFirstOrThrow({
                where: { id: existing.levelId, organizationId, structureId },
              })
            : null
          if ((floor?.levelNumber ?? 0) !== u.level) throw conflict()
          firstId ||= existing.id
          await tx.inventoryUnit.update({
            where: { id: existing.id },
            data: { footprint: u.footprint, interior: u.interior },
          })
        } else {
          if (u.id !== null) throw conflict()
          const k = structureId + ":" + u.level
          let levelId = floors.get(k)
          if (!levelId) {
            const floor = await tx.inventoryLevel.upsert({
              where: { structureId_levelNumber: { structureId, levelNumber: u.level } },
              update: {},
              create: { organizationId, structureId, levelNumber: u.level },
            })
            if (floor.organizationId !== organizationId) throw conflict()
            levelId = floor.id
            floors.set(k, levelId)
          }
          const added = await tx.inventoryUnit.create({
            data: {
              organizationId,
              structureId,
              levelId,
              unitNumber: u.unitNumber,
              footprint: u.footprint,
              interior: u.interior,
              status: "Blocked",
            },
          })
          firstId ||= added.id
          created++
        }
      }
      const counts = { created, linked: units.length - created, blocks: blocks.size }
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorUserId: userId,
          action: "inventory.plan_imported",
          entityType: "project",
          entityId: projectId,
          metadata: counts,
        },
      })
      return { ...counts, firstId }
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  )
  res.json({ data: result })
}
