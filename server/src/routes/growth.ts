import {interiorSchema} from "./plan-import.js"
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { Router, json } from "express"
import { rateLimit } from "express-rate-limit"
import { z } from "zod"
import db from "../../db/prisma.js"
import { requirePermission, type AuthRequest } from "../auth.js"
import { receive, intake, Conflict, outcome, routing } from "../intake.js"
import { canManageSales } from "../tenancy.js"
import { dispatchGoogle } from "../outreach.js"

export const capture = Router()
export const growth = Router()
const digest = (s: string) => createHash("sha256").update(s).digest("hex")
const fields = { source: true, campaign: true, project: true, id: true, active: true }
capture.use(rateLimit({ windowMs: 60000, limit: 90 }), json({ limit: "64kb" }))
capture.get("/:id", async (req, res) => {
  const channel = await db.leadChannel.findFirst({
    where: { id: req.params.id, active: true, secretHash: null },
    select: fields,
  })
  if (!channel) {
    res.sendStatus(404)
    return
  }
  res.json({ data: channel })
})
capture.post("/:id", async (req, res) => {
  const c = await db.leadChannel.findFirst({ where: { id: req.params.id, active: true } })
  if (!c) {
    res.sendStatus(404)
    return
  }
  const body = req.body || {}
  const google = c.source === "Google" && Array.isArray(body.user_column_data)
  if (c.secretHash) {
    const key = google ? body.google_key : req.header("x-lead-key")
    if (typeof key !== "string" || !timingSafeEqual(Buffer.from(digest(key)), Buffer.from(c.secretHash))) {
      res.sendStatus(403)
      return
    }
  } else if (google || body.companyWebsite) {
    res.sendStatus(400)
    return
  }
  const organizationId = c.organizationId
  const sub = await db.subscription.findFirst({
    where: { organizationId, organization: { deleted: false } },
    orderBy: { createdDate: "desc" },
  })
  if (
    !sub ||
    !(
      ["trialing", "active"].includes(sub.status) ||
      (sub.status === "past_due" && sub.graceEndsAt && sub.graceEndsAt > new Date())
    )
  ) {
    res.sendStatus(402)
    return
  }
  if (google && body.is_test === true) {
    res.json({ test: true })
    return
  }
  const cols = google
    ? Object.fromEntries(
        z
          .array(z.object({ column_id: z.string(), string_value: z.string() }))
          .parse(body.user_column_data)
          .map((x) => [x.column_id, x.string_value]),
      )
    : {}
  const eventId = z
    .string()
    .trim()
    .min(1)
    .max(100)
    .parse(google ? body.lead_id : body.eventId)
  const input = intake.parse({
    leadName: google
      ? cols.FULL_NAME || [cols.FIRST_NAME, cols.LAST_NAME].filter(Boolean).join(" ") || "Google lead"
      : body.name,
    leadPhoneNumber: google ? cols.PHONE_NUMBER : body.phone,
    leadEmail: google ? cols.EMAIL : body.email,
    leadSource: c.source,
    notes: body.message,
    consentStatus: body.consent === true ? "granted" : "unknown",
    requirements: {
      project: c.project || body.project,
      location: google ? cols.CITY : body.location,
      type: body.type,
      budget: body.budget,
      days: body.days,
      campaign: c.campaign,
      gclid: google ? body.gcl_id : body.gclid,
      interest: body.interest,
      team: body.team,
    },
  })
  try {
    await receive(organizationId, input, undefined, { provider: c.id, id: eventId })
  } catch (err) {
    if (!(err instanceof Conflict)) throw err
    // Do not expose or merge ambiguous records on a public form.
    await db.providerWebhookEvent.upsert({
      where: { provider_externalEventId: { provider: c.id, externalEventId: organizationId + ":" + eventId } },
      create: {
        organizationId,
        provider: c.id,
        externalEventId: organizationId + ":" + eventId,
        status: "review",
        payload: JSON.parse(JSON.stringify(input)),
      },
      update: {},
    })
  }
  res.json({ received: true })
})

growth.get("/channels", requirePermission("leads.read"), async (req: AuthRequest, res) => {
  const organizationId = req.auth!.organizationId
  const channels = await db.leadChannel.findMany({ where: { organizationId, active: true } })
  res.json({ data: channels.map(({ secretHash, ...c }) => ({ ...c, webhook: !!secretHash })) })
})
growth.post("/channels", requirePermission("leads.write"), async (req: AuthRequest, res) => {
  if (!canManageSales(req.auth!.membershipRole)) {
    res.sendStatus(403)
    return
  }
  const { webhook, ...input } = z
    .object({
      source: z.string().trim().min(1).max(80),
      campaign: z.string().trim().min(1).max(120),
      project: z.string().trim().max(180).optional(),
      webhook: z.boolean(),
    })
    .parse(req.body)
  const key = webhook ? randomBytes(24).toString("hex") : null
  const data = await db.leadChannel.create({
    data: { ...input, organizationId: req.auth!.organizationId, secretHash: key ? digest(key) : null },
    select: fields,
  })
  res.set("Cache-Control", "no-store").json({ data, key })
})
growth.delete("/channels/:id", requirePermission("leads.write"), async (req: AuthRequest, res) => {
  if (!canManageSales(req.auth!.membershipRole)) {
    res.sendStatus(403)
    return
  }
  await db.leadChannel.updateMany({
    where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
    data: { active: false },
  })
  res.sendStatus(204)
})
growth.put("/routing/:id", requirePermission("leads.write"), async (req: AuthRequest, res) => {
  if (!canManageSales(req.auth!.membershipRole)) {
    res.sendStatus(403)
    return
  }
  const organizationId = req.auth!.organizationId
  const rule = routing.parse(req.body)
  const updated = await db.membership.updateMany({
    where: { id: String(req.params.id), organizationId, status: "active" },
    data: { routing: rule },
  })
  if (!updated.count) throw new Conflict("Member unavailable")
  await db.auditEvent.create({
    data: {
      organizationId,
      actorUserId: req.auth!.userId,
      action: "routing.updated",
      entityId: String(req.params.id),
      metadata: rule,
    },
  })
  res.json({ data: rule })
})
const ownedChannels = async (organizationId: string) => ({
  in: (await db.leadChannel.findMany({ where: { organizationId }, select: { id: true } })).map((c) => c.id),
})
growth.get("/lead-desk", requirePermission("leads.read"), async (req: AuthRequest, res) => {
  const organizationId = req.auth!.organizationId
  const where = { organizationId }
  const [org, leads, opportunities, visits, events, reviews] = await Promise.all([
    db.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { timezone: true, currency: true },
    }),
    db.lead.findMany({ where: { ...where, deleted: false }, orderBy: { createdDate: "desc" } }),
    db.opportunity.findMany({
      where: { ...where, deleted: false },
      select: { leadId: true, id: true, stage: true, amount: true, opportunityName: true },
    }),
    db.siteVisit.findMany({ where, select: { id: true, leadId: true, scheduledAt: true, status: true } }),
    db.conversionDispatch.findMany({
      where,
      select: { id: true, leadId: true, provider: true, eventName: true, status: true, createdDate: true },
    }),
    canManageSales(req.auth!.membershipRole)
      ? db.providerWebhookEvent.findMany({
          where: { ...where, status: "review", provider: await ownedChannels(organizationId) },
          select: { id: true, payload: true },
        })
      : [],
  ])
  res.json({ data: { ...org, leads, opportunities, visits, events, reviews } })
})
growth.post("/identity/:id", requirePermission("leads.write"), async (req: AuthRequest, res) => {
  if (!canManageSales(req.auth!.membershipRole)) {
    res.sendStatus(403)
    return
  }
  const organizationId = req.auth!.organizationId
  const leadId = z.string().uuid().parse(req.body.leadId)
  await db.$transaction(async (tx) => {
    const item = await tx.providerWebhookEvent.findFirstOrThrow({
      where: {
        id: String(req.params.id),
        organizationId,
        status: "review",
        provider: await ownedChannels(organizationId),
      },
    })
    await tx.lead.findFirstOrThrow({ where: { id: leadId, organizationId, deleted: false } })
    if (
      !(
        await tx.providerWebhookEvent.updateMany({
          where: { id: item.id, status: "review" },
          data: { status: "processed", processedAt: new Date(), payload: { leadId } },
        })
      ).count
    )
      throw new Conflict("Already resolved")
    await tx.activityEvent.create({
      data: {
        organizationId,
        leadId,
        type: "lead.repeat",
        actorUserId: req.auth!.userId,
        title: "Enquiry matched by manager",
        metadata: item.payload as object,
      },
    })
  })
  res.sendStatus(204)
})
growth.post("/leads/:id/opportunity", requirePermission("deals.write"), async (req: AuthRequest, res) => {
  const organizationId = req.auth!.organizationId
  const lead = await db.lead.findFirstOrThrow({
    where: { organizationId, id: String(req.params.id), deleted: false },
  })
  const { name, amount } = z
    .object({ name: z.string().trim().min(1).max(180), amount: z.number().positive().max(1e13) })
    .parse(req.body)
  const data = await db.opportunity.create({
    data: {
      organizationId,
      leadId: lead.id,
      opportunityName: name,
      amount: String(amount),
      leadSource: lead.leadSource,
      stage: "Prospecting",
      assignUser: lead.assignedTo,
      createBy: req.auth!.userId,
    },
  })
  await db.activityEvent.create({
    data: {
      organizationId,
      leadId: lead.id,
      type: "opportunity.created",
      title: "Opportunity created",
      description: name,
      actorUserId: req.auth!.userId,
    },
  })
  res.status(201).json({ data })
})
growth.post("/site-visits/:id/complete", requirePermission("leads.write"), async (req: AuthRequest, res) => {
  const organizationId = req.auth!.organizationId
  await db.$transaction(async (tx) => {
    const visit = await tx.siteVisit.findFirstOrThrow({ where: { organizationId, id: String(req.params.id) } })
    if (!visit.leadId || visit.status !== "scheduled" || visit.scheduledAt > new Date())
      throw new Conflict("Only a due visit can be completed")
    const lead = await tx.lead.findFirstOrThrow({ where: { organizationId, id: visit.leadId, deleted: false } })
    await tx.siteVisit.update({
      where: { id: visit.id, status: "scheduled" },
      data: { status: "completed", outcome: z.string().trim().min(1).max(1000).parse(req.body.outcome) },
    })
    await outcome(tx, lead, "SiteVisitCompleted", visit.id)
    await tx.activityEvent.create({
      data: {
        organizationId,
        leadId: lead.id,
        type: "visit.completed",
        title: "Site visit completed",
        description: req.body.outcome,
        actorUserId: req.auth!.userId,
      },
    })
  })
  res.sendStatus(204)
})
growth.post("/google/dispatch", requirePermission("meta.sync"), async (req: AuthRequest, res) => {
  res.json({ sent: await dispatchGoogle(req.auth!.organizationId) })
})

growth.patch("/units/:id", requirePermission("inventory.manage"), async (req: AuthRequest, res) => {
  const uri = z.string().url().startsWith("https://").max(2000).nullable().optional()
  const patch = z
    .object({
      interior:interiorSchema.optional(),
      planUrl: uri,
      photoUrl: uri,
      modelUrl: uri,
      listingPrice: z.number().positive().max(1e13).optional(),
      status: z.enum(["Available", "Hold", "Blocked"]).optional(),
    })
    .parse(req.body)
  const organizationId = req.auth!.organizationId,
    id = String(req.params.id)
  await db.$transaction(async (tx) => {
    const ok = await tx.inventoryUnit.updateMany({
      where: {
        organizationId,
        id,
        ...(patch.status || patch.listingPrice ? { status: { in: ["Available", "Hold", "Blocked"] } } : {}),
      },
      data: { ...patch, ...(patch.status ? { statusChangedAt: new Date() } : {}) },
    })
    if (!ok.count) throw new Conflict("Unit unavailable. Refresh the inventory.")
    const unit = await tx.inventoryUnit.findUniqueOrThrow({ where: { id } })
    if (unit.legacyPropertyId && (patch.status || patch.listingPrice)) {
      const scope = { organizationId, unitNumber: unit.unitNumber }
      await tx.propertyUnit.updateMany({
        where: { ...scope, propertyId: unit.legacyPropertyId },
        data: { status: patch.status, listingPrice: patch.listingPrice },
      })
      await tx.property.updateMany({
        where: { ...scope, id: unit.legacyPropertyId },
        data: { status: patch.status, listingPrice: patch.listingPrice?.toString() },
      })
    }
    await tx.auditEvent.create({
      data: {
        organizationId,
        actorUserId: req.auth!.userId,
        action: "unit.updated",
        entityId: id,
        metadata: patch.interior ? {rooms:patch.interior.rooms.length} : patch,
      },
    })
  })
  res.sendStatus(204)
})

growth.post("/deals/:id/approve", requirePermission("deals.execute"), async (req: AuthRequest, res) => {
  const data = await db.salesDeal.update({
    where: { id: String(req.params.id), organizationId: req.auth!.organizationId, status: "Draft" },
    data: { approvedBy: req.auth!.userId },
  })
  await db.auditEvent.create({
    data: {
      organizationId: data.organizationId,
      actorUserId: req.auth!.userId,
      action: "discount.approved",
      entityId: data.id,
    },
  })
  res.sendStatus(204)
})

growth.post("/deals/:id/book", requirePermission("deals.execute"), async (req: AuthRequest, res) => {
  const organizationId = req.auth!.organizationId,
    actorUserId = req.auth!.userId
  await db.$transaction(
    async (tx) => {
      const deal = await tx.salesDeal.findFirstOrThrow({ where: { organizationId, id: String(req.params.id) } })
      if (deal.status !== "Reserved") throw new Conflict("Reserve the unit first")
      const locked = await tx.inventoryUnit.updateMany({
        where: { id: deal.unitId, organizationId, status: "Reserved" },
        data: { status: "Booked", statusChangedAt: new Date() },
      })
      if (!locked.count) throw new Conflict("This reservation has changed")
      const unit = await tx.inventoryUnit.findUniqueOrThrow({ where: { id: deal.unitId } })
      if (unit.legacyPropertyId)
        await tx.property.updateMany({
          where: { organizationId, id: unit.legacyPropertyId, unitNumber: unit.unitNumber },
          data: { status: "Booked" },
        })
      if (unit.legacyPropertyId)
        await tx.propertyUnit.updateMany({
          where: { organizationId, propertyId: unit.legacyPropertyId, unitNumber: unit.unitNumber },
          data: { status: "Booked" },
        })
      await tx.salesDeal.update({
        where: { id: deal.id, status: "Reserved" },
        data: { status: "Booked", approvedBy: actorUserId },
      })
      await tx.auditEvent.create({
        data: { organizationId, actorUserId, action: "booking.approved", entityId: deal.id },
      })
      if (deal.leadId) {
        const lead = await tx.lead.findFirstOrThrow({ where: { organizationId, id: deal.leadId, deleted: false } })
        await outcome(tx, lead, "BookingCompleted", deal.id)
        await tx.activityEvent.create({
          data: {
            organizationId,
            actorUserId,
            leadId: lead.id,
            type: "booking.completed",
            title: "Booking approved · " + deal.dealNumber,
          },
        })
      }
    },
    { isolationLevel: "Serializable" },
  )
  res.sendStatus(204)
})

growth.post(
  "/check-ins",
  requirePermission("communications.send"),
  requirePermission("leads.write"),
  async (req: AuthRequest, res) => {
    const organizationId = req.auth!.organizationId
    const { ids, channel, when } = z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(100),
        channel: z.enum(["sms", "whatsapp", "email"]),
        when: z.coerce.date().min(new Date()),
      })
      .parse(req.body)
    const { integrationConfig } = await import("../integration-config.js")
    const config = await integrationConfig<Record<string, string>>(organizationId, "nurture")
    if (process.env.ESTATE_OUTREACH !== "enabled" || !config?.[channel + "_check_in"])
      throw new Conflict("Enable the outreach worker and configure an approved check-in template first")
    const leads = await db.lead.findMany({
      where: {
        organizationId,
        id: { in: ids },
        deleted: false,
        consentStatus: "granted",
        leadStatus: { not: "Converted" },
      },
    })
    const eligible = leads.filter((l) => (channel === "email" ? l.leadEmail : l.phoneE164))
    if (eligible.length !== ids.length)
      throw new Conflict("Select unconverted leads with consent and a contact address for this channel")
    const result = await db.followUp.createMany({
      data: eligible.map((l) => ({
        organizationId,
        createdBy: req.auth!.userId,
        ownerId: l.assignedTo,
        leadId: l.id,
        followUpDate: when,
        notes: "Approved check-in",
        providerJobId: "approved:check_in",
        followUpType: channel,
      })),
    })
    res.json(result)
  },
)

growth.get("/site-properties", requirePermission("properties.read"), async (req: AuthRequest, res) => {
  res.json({
    data: await db.property.findMany({
      where: { organizationId: req.auth!.organizationId, deleted: false },
      select: { id: true, title: true, propertyAddress: true },
    }),
  })
})

growth.get("/projects/:id/records", requirePermission("financials.read"), async (req: AuthRequest, res) => {
  const organizationId = req.auth!.organizationId,
    projectId = String(req.params.id)
  const scope = { organizationId, projectId }
  await db.realEstateProject.findFirstOrThrow({ where: { id: projectId, organizationId } })
  const [deals, batches, structures, docs] = await Promise.all([
    db.salesDeal.findMany({
      where: scope,
      select: {
        id: true,
        dealNumber: true,
        paymentSchedule: true,
        status: true,
        documents: true,
        netSaleValue: true,
        currency: true,
      },
    }),
    db.inventoryGenerationBatch.findMany({ where: scope, select: { id: true } }),
    db.inventoryStructure.findMany({ where: scope, select: { id: true } }),
    db.estateItem.findMany({
      where: { ...scope, kind: "Project document", status: "Active" },
      select: { id: true, title: true, details: true },
    }),
  ])
  const [receipts, units] = await Promise.all([
    db.dealPayment.findMany({
      where: { organizationId, dealId: { in: deals.map((d) => d.id) }, status: "Confirmed" },
      select: { id: true, dealId: true, reference: true, amount: true, paidAt: true },
    }),
    db.inventoryUnit.findMany({
      where: { organizationId, structureId: { in: structures.map((s) => s.id) } },
      select: { id: true },
    }),
  ])
  const audit = await db.auditEvent.findMany({
    where: {
      organizationId,
      entityId: { in: [projectId, ...[...deals, ...units, ...batches, ...receipts].map((r) => r.id)] },
    },
    orderBy: { createdDate: "desc" },
    take: 250,
    select: { id: true, entityId: true, action: true, actorUserId: true, createdDate: true },
  })
  res.json({ data: { deals, receipts, audit, docs } })
})

growth.get("/supervisor-alerts", requirePermission("leads.read"), async (req: AuthRequest, res) => {
  if (!canManageSales(req.auth!.membershipRole)) {
    res.sendStatus(403)
    return
  }
  const organizationId = req.auth!.organizationId
  const late = await db.lead.count({
    where: {
      organizationId,
      deleted: false,
      firstResponseDueAt: { lt: new Date() },
      firstRespondedAt: null,
      OR: [
        { leadStatus: null },
        {
          leadStatus: {
            notIn: ["Converted", "Closed Lost", "Lost", "Contacted", "Qualified", "Appointment", "Offer Made"],
          },
        },
      ],
    },
  })
  res.json({ data: { late } })
})
