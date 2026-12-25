import { z } from "zod"
import type { Prisma, Lead } from "@prisma/client"
import prisma from "../db/prisma.js"
import { normalizeEmail, normalizePhone } from "./providers.js"

export const requirements = z.object({
  project: z.string().trim().max(180).optional(),
  location: z.string().trim().max(180).optional(),
  team: z.string().trim().max(80).optional(),
  type: z.string().trim().max(80).optional(),
  budget: z.number().positive().max(1e13).optional(),
  days: z.number().int().min(0).max(3650).optional(),
  interest: z.enum(["Exploring", "Interested", "Ready"]).optional(),
  instagram: z
    .string()
    .regex(/^[\w.]{1,30}$/)
    .optional(),
  x: z
    .string()
    .regex(/^\w{1,15}$/)
    .optional(),
  snapchat: z
    .string()
    .regex(/^[\w.-]{1,32}$/)
    .optional(),
  campaign: z.string().trim().max(180).optional(),
  gclid: z.string().max(250).optional(),
})
export const routing = z
  .object({
    available: z.boolean().default(true),
    project: z.string().trim().max(180).optional(),
    team: z.string().trim().max(80).optional(),
    location: z.string().trim().max(180).optional(),
    min: z.number().min(0).optional(),
    max: z.number().min(0).optional(),
  })
  .refine((v) => !v.min || !v.max || v.min <= v.max)
export const intake = z
  .object({
    leadName: z.string().trim().min(1).max(180),
    leadPhoneNumber: z.string().trim().max(24).optional(),
    leadEmail: z.string().trim().email().max(190).or(z.literal("")).optional(),
    leadSource: z.string().trim().min(1).max(120).default("Manual"),
    leadAddress: z.string().max(190).optional(),
    notes: z.string().max(10000).optional(),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).default("Medium"),
    requirements: requirements.default({}),
    consentStatus: z.enum(["unknown", "granted", "revoked"]).default("unknown"),
    assignedTo: z.string().uuid().nullish(),
    preferredLanguage: z.string().max(20).optional(),
    leadStatus: z.string().max(80).default("New"),
  })
  .refine(
    (v) =>
      (v.leadEmail || v.leadPhoneNumber) &&
      (!v.leadPhoneNumber ||
        (/^[+\d ()-]+$/.test(v.leadPhoneNumber) && /^\+\d{7,15}$/.test(normalizePhone(v.leadPhoneNumber)))),
    "Provide a valid phone or email",
  )
type Details = z.infer<typeof requirements>
export function fit(raw: unknown, buyer: Details, role: string) {
  const rule = routing.parse(raw || {})
  if (!rule.available) return -1
  let score = role === "agent" ? 1 : 0
  for (const key of ["project", "location", "team"] as const) {
    if (!rule[key]) continue
    if (rule[key]?.toLowerCase() !== buyer[key]?.toLowerCase()) return -1
    score += 4
  }
  if (rule.min || rule.max) {
    if (!buyer.budget || buyer.budget < (rule.min || 0) || buyer.budget > (rule.max || Infinity)) return -1
    score += 2
  }
  return score
}
export class Conflict extends Error {
  status = 409
}

export async function outcome(
  tx: Prisma.TransactionClient,
  lead: Lead,
  stage: "Lead" | "QualifiedLead" | "SiteVisitCompleted" | "BookingCompleted" | "Purchase",
  ref = lead.id,
  value?: number,
  currency?: string,
) {
  const organizationId = lead.organizationId
  const eventId = [lead.id, stage, ref].join(":")
  if (lead.consentStatus !== "granted") return
  const provider =
    lead.metaLeadId || /meta|facebook|instagram/i.test(lead.leadSource || "")
      ? "meta"
      : /google/i.test(lead.leadSource || "")
        ? "google"
        : null
  if (!provider) return
  await tx.conversionDispatch.upsert({
    where: { organizationId_eventId: { organizationId, eventId } },
    update: {},
    create: {
      organizationId,
      leadId: lead.id,
      eventId,
      provider,
      eventName: stage,
      payload: {
        event_time: Math.floor(Date.now() / 1000),
        ...(value !== undefined ? { value, currency: currency || "INR" } : {}),
      },
    },
  })
}

export async function receive(
  organizationId: string,
  input: z.infer<typeof intake>,
  actor?: string,
  event?: { provider: string; id: string; meta?: string },
) {
  const phone = normalizePhone(input.leadPhoneNumber),
    email = normalizeEmail(input.leadEmail)
  return prisma.$transaction(
    async (tx) => {
      // Serialize only this workspace's intake so retries and simultaneous submissions share an owner.
      await tx.$queryRaw(PrismaSql(organizationId))
      if (event) {
        const key = { provider: event.provider, externalEventId: organizationId + ":" + event.id }
        const seen = await tx.providerWebhookEvent.findUnique({ where: { provider_externalEventId: key } })
        if (seen) {
          if (seen.status !== "processed") throw new Conflict("Pending identity review")
          const id = z
            .string()
            .uuid()
            .parse((seen.payload as { leadId: string }).leadId)
          const lead = await tx.lead.findFirstOrThrow({ where: { id, organizationId } })
          return { lead, repeat: true, replay: true }
        }
      }
      const match = await tx.lead.findMany({
        where: {
          organizationId,
          deleted: false,
          OR: [
            ...(phone ? [{ phoneE164: phone }, { leadPhoneNumber: input.leadPhoneNumber }] : []),
            ...(email ? [{ leadEmail: email }] : []),
            ...(event?.meta ? [{ metaLeadId: event.meta }] : []),
          ],
        },
        take: 2,
      })
      if (match.length > 1) throw new Conflict("Multiple identities match. Review the phone and email separately.")
      const old = match[0]
      if (
        old &&
        ((phone && old.phoneE164 && old.phoneE164 !== phone) ||
          (email && old.leadEmail && normalizeEmail(old.leadEmail) !== email))
      )
        throw new Conflict("The phone and email disagree with an existing lead. Review the contact first.")
      const team = await tx.membership.findMany({
        where: {
          organizationId,
          status: "active",
          user: { deleted: false },
          role: { in: ["agent", "sales_manager", "organization_owner", "organization_admin", "platform_owner"] },
        },
        orderBy: [{ lastAssignedAt: "asc" }, { id: "asc" }],
      })
      const ranked = team
        .map((m) => ({ ...m, score: fit(m.routing, input.requirements, m.role) }))
        .filter((m) => m.score >= 0)
        .sort((a, b) => b.score - a.score)
      if (input.assignedTo && !team.some((m) => m.userId === input.assignedTo))
        throw new Conflict("Choose an active sales member")
      const retained = team.find((m) => m.userId === old?.assignedTo)
      const assignedTo = retained?.userId || input.assignedTo || ranked[0]?.userId || null
      const now = new Date(),
        due = new Date(now.getTime() + 300000)
      if (!retained && assignedTo)
        await tx.membership.update({
          where: { organizationId_userId: { organizationId, userId: assignedTo } },
          data: { lastAssignedAt: now },
        })
      const lead = old
        ? await tx.lead.update({
            where: { id: old.id },
            data: {
              assignedTo,
              ...(event?.meta && !old.metaLeadId ? { metaLeadId: event.meta } : {}),
              ...(!old.phoneE164 && phone ? { phoneE164: phone, leadPhoneNumber: input.leadPhoneNumber } : {}),
              ...(!old.leadEmail && email ? { leadEmail: email } : {}),
            },
          })
        : await tx.lead.create({
            data: {
              ...input,
              organizationId,
              assignedTo,
              metaLeadId: event?.meta,
              createBy: actor,
              leadEmail: email || null,
              phoneE164: phone || null,
              firstResponseDueAt: due,
              nextFollowUpDate: due,
            },
          })
      const leadId = lead.id
      if (event)
        await tx.providerWebhookEvent.create({
          data: {
            provider: event.provider,
            externalEventId: organizationId + ":" + event.id,
            organizationId,
            status: "processed",
            processedAt: now,
            payload: { leadId },
          },
        })
      if (!event?.meta)
        await tx.attributionTouch.create({
          data: {
            organizationId,
            leadId,
            source: input.leadSource,
            campaignExternalId: input.requirements.campaign,
            referral: input.requirements,
          },
        })
      await tx.activityEvent.create({
        data: {
          organizationId,
          leadId,
          actorUserId: actor,
          type: old ? "lead.repeat" : "lead.created",
          title: (old ? "Repeat enquiry · " : "Lead received · ") + input.leadSource,
          metadata: { ...input.requirements, notes: input.notes || "", assignedTo },
        },
      })
      await tx.followUp.create({
        data: {
          organizationId,
          leadId,
          ownerId: assignedTo,
          createdBy: actor,
          followUpDate: due,
          followUpType: phone ? "call" : "email",
          notes: (old ? "Repeat enquiry" : "First response") + " · " + input.leadSource,
          priority: "high",
        },
      })
      if (!old) await outcome(tx, lead, "Lead")
      return { lead, repeat: Boolean(old), replay: false }
    },
    { isolationLevel: "ReadCommitted", timeout: 15000 },
  )
}
import { Prisma as Runtime } from "@prisma/client"
function PrismaSql(id: string) {
  return Runtime.sql`SELECT _id FROM organization_records WHERE _id = ${id} FOR UPDATE`
}
