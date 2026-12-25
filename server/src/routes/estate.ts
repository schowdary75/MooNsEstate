import { Router } from "express"
import { z } from "zod"
import db from "../../db/prisma.js"
import { type AuthRequest, requirePermission } from "../auth.js"
import { Conflict } from "../intake.js"
import { emitToOrganization } from "../realtime.js"
import type { Prisma, EstateItem } from "@prisma/client"

export const estate = Router()
const financeRoles = ["platform_owner", "organization_owner", "organization_admin", "finance"]
const finance = (role?: string) => financeRoles.includes(role || "")
const access = (req: AuthRequest) => {
  const { organizationId, userId, membershipRole } = req.auth!
  if (!finance(membershipRole) && membershipRole !== "sales_manager")
    throw Object.assign(new Error("Manager access required"), { status: 403 })
  return { organizationId, userId, financial: finance(membershipRole) }
}
const kinds = [
  "Asset",
  "Inspection plan",
  "Inspection",
  "Work order",
  "Vendor",
  "Service agreement",
  "Material",
  "Meter",
  "Lease",
  "Rent",
  "Handover",
  "Update",
  "Complaint",
  "Warranty",
  "Defect",
  "Broker",
  "Transfer",
  "Project document",
  "Budget",
  "Purchase order",
  "Vendor invoice",
  "Expense",
  "Payroll",
  "Commission",
  "Refund",
  "Credit note",
  "Depreciation",
  "Journal",
] as const
const financial = kinds.slice(kinds.indexOf("Budget"))
const accounts = [
  "Bank",
  "Receivables",
  "Fixed assets",
  "Accumulated depreciation",
  "GST input",
  "TDS receivable",
  "Payables",
  "GST payable",
  "TDS payable",
  "Deposits",
  "Equity",
  "Rental income",
  "Sales",
  "Marketing",
  "Construction",
  "Payroll",
  "Maintenance",
  "Utilities",
  "Commission",
  "Depreciation",
  "Other expense",
] as const
const money = z.number().positive().max(1e13).multipleOf(0.01)
const itemSchema = z.object({
  projectId: z.string().uuid(),
  unitId: z.string().uuid().optional(),
  parentId: z.string().uuid().optional(),
  dealId: z.string().uuid().optional(),
  kind: z.enum(kinds),
  title: z.string().trim().min(1).max(180),
  ownerId: z.string().uuid().optional(),
  dueAt: z.coerce.date().optional(),
  amount: money.optional(),
  buyerEmail: z.string().email().max(180).optional(),
  details: z
    .object({
      notes: z.string().max(3000).optional(),
      url: z.string().url().startsWith("https://").max(2000).optional(),
      trade: z.string().trim().max(80).optional(),
      interval: z.number().int().min(1).max(3650).optional(),
      end: z.string().date().optional(),
      quantity: z.number().min(0).optional(),
      previous: z.number().min(0).optional(),
      rate: z.number().min(0).max(1e9).optional(),
      debit: z.enum(accounts).optional(),
      credit: z.enum(accounts).optional(),
      category: z.enum(accounts).optional(),
      months: z.number().int().min(1).max(600).optional(),
    })
    .default({}),
})
type Details = z.infer<typeof itemSchema>["details"]
type Tx = Prisma.TransactionClient
const publicKinds = ["Complaint", "Warranty", "Defect", "Work order", "Handover", "Update", "Rent", "Lease"]
const requestTypes = ["Complaint", "Warranty", "Defect", "Work order"] as const
export const faultSchema = z.object({
  unitId: z.string().uuid(),
  kind: z.enum(requestTypes),
  title: z.string().trim().min(2).max(180),
  trade: z.enum(["Electrical", "Plumbing", "General", "HVAC", "Civil"]),
  notes: z.string().max(2000).optional(),
})

export async function residentData(organizationId: string, buyerId: string) {
  const deals = await db.salesDeal.findMany({
    where: { organizationId, buyerProfileId: buyerId, status: { in: ["Booked", "AgreementExecuted"] } },
    select: {
      id: true,
      dealNumber: true,
      agreementNumber: true,
      unitId: true,
      projectId: true,
      documents: true,
      paymentSchedule: true,
      netSaleValue: true,
      currency: true,
      status: true,
    },
  })
  const leases = await db.estateItem.findMany({
    where: { organizationId, buyerId, kind: "Lease", status: "Active" },
  })
  const unitIds = [...deals.map((d) => d.unitId), ...leases.flatMap((l) => (l.unitId ? [l.unitId] : []))]
  const projects = [...deals.map((d) => d.projectId), ...leases.map((l) => l.projectId)]
  const [units, receipts, items] = await Promise.all([
    db.inventoryUnit.findMany({
      where: { organizationId, id: { in: unitIds } },
      select: { id: true, unitNumber: true, unitType: true },
    }),
    db.dealPayment.findMany({
      where: { organizationId, dealId: { in: deals.map((d) => d.id) }, status: "Confirmed" },
      select: { id: true, dealId: true, amount: true, paidAt: true, reference: true },
    }),
    db.estateItem.findMany({
      where: {
        organizationId,
        kind: { in: publicKinds },
        OR: [{ buyerId }, { kind: "Update", buyerId: null, unitId: null, projectId: { in: projects } }],
      },
      orderBy: { updatedDate: "desc" },
      select: {
        id: true,
        title: true,
        kind: true,
        status: true,
        dueAt: true,
        amount: true,
        details: true,
        updatedDate: true,
      },
    }),
  ])
  return { deals, receipts, items, units }
}

export async function reportFault(organizationId: string, buyerId: string, input: z.infer<typeof faultSchema>) {
  const unitId = input.unitId
  const deal = await db.salesDeal.findFirst({
    where: { organizationId, buyerProfileId: buyerId, unitId, status: { in: ["Booked", "AgreementExecuted"] } },
  })
  const lease = await db.estateItem.findFirst({
    where: { organizationId, buyerId, unitId, kind: "Lease", status: "Active" },
  })
  const projectId = deal?.projectId || lease?.projectId
  if (!projectId) throw new Conflict("This unit is not linked to your account")
  const plans = await db.estateItem.findMany({
    where: { organizationId, projectId, kind: "Service agreement", status: "Active", ownerId: { not: null } },
  })
  const active = await db.membership.findMany({
    where: { organizationId, status: "active", user: { deleted: false } },
    select: { userId: true },
  })
  const team = plans.find(
    (p) => (p.details as Details).trade === input.trade && active.some((a) => a.userId === p.ownerId),
  )
  const manager = await db.membership.findFirst({
    where: {
      organizationId,
      status: "active",
      role: { in: ["organization_owner", "organization_admin", "sales_manager"] },
    },
  })
  const ownerId = team?.ownerId || manager?.userId
  const ticket = await db.$transaction(async (tx) => {
    const data = {
      organizationId,
      buyerId,
      projectId,
      unitId,
      createdBy: buyerId,
      title: input.title,
      ownerId,
      status: "Open",
      details: { notes: input.notes || "", trade: input.trade },
    }
    const item = await tx.estateItem.create({ data: { ...data, kind: input.kind } })
    if (input.kind !== "Work order")
      await tx.estateItem.create({ data: { ...data, kind: "Work order", parentId: item.id } })
    return item
  })
  emitToOrganization(organizationId, "estate.ticket", { id: ticket.id, ownerId })
  return ticket.id
}

async function journal(tx: Tx, item: EstateItem, postedBy: string, debit: string, credit: string, ref = "post") {
  if (!item.amount || Number(item.amount) <= 0 || debit === credit)
    throw new Conflict("Enter a positive amount and different accounts")
  await tx.journal.create({
    data: {
      organizationId: item.organizationId,
      projectId: item.projectId,
      postedBy,
      reference: ref + "-" + item.id,
      description: item.title,
      amount: item.amount,
      debit,
      credit,
    },
  })
}
function monthAfter(date: Date) {
  const next = new Date(date)
  next.setUTCDate(1)
  next.setUTCMonth(next.getUTCMonth() + 1)
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
  next.setUTCDate(Math.min(last, date.getUTCDate()))
  return next
}
export async function scheduleEstate(organizationId?: string) {
  const now = new Date()
  // Do not keep an expired tenant active until the next monthly bill.
  const leases = await db.estateItem.findMany({
    where: { organizationId, kind: "Lease", status: "Active", dueAt: { gt: now } },
    select: { id: true, details: true, updatedDate: true },
  })
  const today = now.toISOString().slice(0, 10)
  for (const lease of leases) {
    const end = (lease.details as Details).end
    if (end && end < today)
      await db.estateItem.updateMany({
        where: { id: lease.id, updatedDate: lease.updatedDate, status: "Active" },
        data: { status: "Expired" },
      })
  }
  const due = await db.estateItem.findMany({
    where: {
      organizationId,
      kind: { in: ["Lease", "Inspection plan", "Depreciation"] },
      status: "Active",
      dueAt: { lte: now },
    },
    orderBy: { dueAt: "asc" },
    take: 100,
  })
  for (const item of due) {
    await db.$transaction(async (tx) => {
      const when = item.dueAt!,
        d = item.details as Details
      const lease = item.kind === "Lease",
        asset = item.kind === "Depreciation"
      const next = lease || asset ? monthAfter(when) : new Date(when.getTime() + 86400000 * (d.interval || 30))
      const expired = lease && d.end && when.toISOString().slice(0, 10) > d.end
      const claim = await tx.estateItem.updateMany({
        where: { id: item.id, status: "Active", dueAt: when },
        data: { dueAt: next, status: expired ? "Expired" : "Active" },
      })
      if (!claim.count || expired) return
      const kind = lease ? "Rent" : asset ? "Depreciation" : "Inspection"
      const data = await tx.estateItem.create({
        data: {
          organizationId: item.organizationId,
          projectId: item.projectId,
          unitId: item.unitId,
          buyerId: item.buyerId,
          parentId: item.id,
          createdBy: item.createdBy,
          ownerId: item.ownerId,
          title: (kind + " · " + item.title + " · " + when.toISOString().slice(0, 10)).slice(0, 190),
          kind,
          status: lease ? "Due" : asset ? "Posted" : "Open",
          amount: item.amount,
          dueAt: when,
          details: {},
        },
      })
      if (lease) await journal(tx, data, item.createdBy, "Receivables", "Rental income")
      if (asset) {
        await journal(tx, data, item.createdBy, "Depreciation", "Accumulated depreciation")
        const count = await tx.estateItem.count({ where: { parentId: item.id, kind } })
        if (count >= (d.months || 1))
          await tx.estateItem.update({ where: { id: item.id }, data: { status: "Complete" } })
      }
    })
  }
}
export function startEstateScheduler() {
  const tick = () =>
    void scheduleEstate().catch(() => console.warn("Estate scheduling failed. Check due schedules."))
  tick()
  setInterval(tick, 3600000).unref()
}

estate.get("/estate/statements", requirePermission("financials.read"), async (req: AuthRequest, res) => {
  const { userId, financial } = access(req)
  if (!financial) {
    res.sendStatus(403)
    return
  }
  // Only companies in which this user holds an active finance or administrator membership.
  const companies = await db.organization.findMany({
    where: { deleted: false, memberships: { some: { userId, status: "active", role: { in: financeRoles } } } },
    select: { id: true, name: true, currency: true },
  })
  const lines = await db.journal.groupBy({
    by: ["organizationId", "projectId", "debit", "credit"],
    where: { organizationId: { in: companies.map((c) => c.id) } },
    _sum: { amount: true },
  })
  const projects = await db.realEstateProject.findMany({
    where: { organizationId: { in: companies.map((c) => c.id) } },
    select: { id: true, name: true, organizationId: true },
  })
  res.json({
    data: companies.map((c) => ({
      ...c,
      projects: projects
        .filter((p) => p.organizationId === c.id)
        .map((p) => {
          const balances: Record<string, number> = {}
          for (const line of lines.filter((l) => l.organizationId === c.id && l.projectId === p.id)) {
            const cents = Math.round(Number(line._sum.amount) * 100)
            balances[line.debit] = (balances[line.debit] || 0) + cents
            balances[line.credit] = (balances[line.credit] || 0) - cents
          }
          const total = (start: number, end?: number) =>
            accounts.slice(start, end).reduce((s, k) => s + (balances[k] || 0), 0) / 100
          return {
            id: p.id,
            name: p.name,
            assets: total(0, 6),
            liabilities: -total(6, 10),
            equity: -total(10, 11),
            income: -total(11, 13),
            expenses: total(13),
            cash: (balances.Bank || 0) / 100,
          }
        }),
    })),
  })
})

estate.get("/estate/assigned", async (req: AuthRequest, res) => {
  const { organizationId, userId } = req.auth!
  const data = await db.estateItem.findMany({
    where: {
      organizationId,
      ownerId: userId,
      kind: { in: ["Work order", "Inspection"] },
      status: { in: ["Open", "In progress"] },
    },
    select: {
      id: true,
      kind: true,
      title: true,
      details: true,
      status: true,
      dueAt: true,
      projectId: true,
      unitId: true,
    },
  })
  const units = await db.inventoryUnit.findMany({
    where: { organizationId, id: { in: data.flatMap((i) => (i.unitId ? [i.unitId] : [])) } },
    select: { id: true, unitNumber: true },
  })
  const projects = await db.realEstateProject.findMany({
    where: { organizationId, id: { in: data.map((i) => i.projectId) } },
    select: { id: true, name: true },
  })
  res.json({
    data: data.map((i) => ({
      ...i,
      project: projects.find((p) => p.id === i.projectId)?.name,
      unit: units.find((u) => u.id === i.unitId)?.unitNumber,
    })),
  })
})
estate.get("/estate", async (req: AuthRequest, res) => {
  const { organizationId, financial: canPost } = access(req)
  const [items, entries, projects, org, deals, receipts, expenses] = await Promise.all([
    db.estateItem.findMany({
      where: { organizationId, ...(!canPost ? { kind: { notIn: [...financial] } } : {}) },
      orderBy: { updatedDate: "desc" },
    }),
    canPost ? db.journal.findMany({ where: { organizationId }, orderBy: { postedAt: "desc" } }) : [],
    db.realEstateProject.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true, name: true } }),
    db.salesDeal.findMany({
      where: { organizationId },
      select: {
        id: true,
        projectId: true,
        unitId: true,
        dealNumber: true,
        buyerProfileId: true,
        netSaleValue: true,
        status: true,
        brokerage: true,
        baseCost: true,
        directExpenses: true,
      },
    }),
    db.dealPayment.findMany({
      where: { organizationId, status: "Confirmed" },
      select: { dealId: true, amount: true },
    }),
    db.dealExpense.findMany({ where: { organizationId }, select: { dealId: true, amount: true } }),
  ])
  res.json({
    data: {
      items,
      entries,
      projects,
      org,
      deals,
      receipts,
      expenses,
      accounts,
      canPost,
      kinds: kinds.filter((k) => k !== "Rent" && (canPost || !financial.includes(k))),
    },
  })
})
estate.post("/estate", async (req: AuthRequest, res) => {
  const { organizationId, userId, financial: canPost } = access(req)
  const { buyerEmail, ...input } = itemSchema.parse(req.body)
  const { kind, projectId, unitId, dealId, details: d, dueAt } = input
  if ((financial.includes(kind) || ["Lease", "Rent", "Transfer"].includes(kind)) && !canPost) {
    res.sendStatus(403)
    return
  }
  if (kind === "Rent") throw new Conflict("Rent is generated from a lease")
  await db.realEstateProject.findFirstOrThrow({ where: { organizationId, id: projectId } })
  if (unitId) {
    const unit = await db.inventoryUnit.findFirstOrThrow({ where: { id: unitId, organizationId } })
    await db.inventoryStructure.findFirstOrThrow({ where: { id: unit.structureId, organizationId, projectId } })
  }
  if (dealId) await db.salesDeal.findFirstOrThrow({ where: { organizationId, projectId, id: dealId, unitId } })
  if (input.parentId)
    await db.estateItem.findFirstOrThrow({ where: { id: input.parentId, organizationId, projectId } })
  if (input.ownerId)
    await db.membership.findFirstOrThrow({ where: { organizationId, userId: input.ownerId, status: "active" } })
  if (kind === "Service agreement" && (!d.trade || !input.ownerId))
    throw new Conflict("Choose a trade and assignee")
  if (kind === "Project document" && !d.url) throw new Conflict("Add a protected document link")
  if (kind === "Meter") {
    if (d.previous == null || d.quantity == null || d.quantity < d.previous || !d.rate)
      throw new Conflict("Check meter readings and unit rate")
    input.amount = money.parse(Math.round((d.quantity - d.previous) * d.rate * 100) / 100)
  }
  if (kind === "Inspection plan" && (!dueAt || !d.interval))
    throw new Conflict("Set the first inspection and repeat interval")
  if (
    kind === "Lease" &&
    (!dueAt || !unitId || !buyerEmail || !input.amount || !d.end || dueAt.toISOString().slice(0, 10) > d.end)
  )
    throw new Conflict("Enter tenant, unit, monthly rent, first due date and lease end")
  if (kind === "Transfer" && (!dealId || !buyerEmail)) throw new Conflict("Choose the sale and new buyer")
  if (financial.includes(kind) && !input.amount) throw new Conflict("Amount required")
  if (kind === "Journal" && (!d.credit || !d.debit || d.credit === d.debit))
    throw new Conflict("Select debit and credit accounts")
  if (kind === "Depreciation" && (!d.months || !dueAt))
    throw new Conflict("Set the monthly charge, months and first posting date")
  const data = await db.$transaction(
    async (tx) => {
      const buyer = buyerEmail
        ? await tx.buyerProfile.upsert({
            where: { organizationId_email: { organizationId, email: buyerEmail.toLowerCase() } },
            create: { organizationId, email: buyerEmail.toLowerCase() },
            update: {},
          })
        : null
      if (kind === "Lease") {
        const existing = await tx.estateItem.findFirst({
          where: { organizationId, unitId, kind, status: "Active" },
        })
        if (existing) throw new Conflict("Active lease already exists")
      }
      const status =
        financial.includes(kind) || kind === "Transfer"
          ? "Pending"
          : [
                "Lease",
                "Inspection plan",
                "Service agreement",
                "Asset",
                "Vendor",
                "Broker",
                "Material",
                "Project document",
              ].includes(kind)
            ? "Active"
            : ["Handover", "Update"].includes(kind)
              ? "Published"
              : "Open"
      return tx.estateItem.create({
        data: { ...input, organizationId, buyerId: buyer?.id, createdBy: userId, status },
      })
    },
    { isolationLevel: "Serializable" },
  )
  res.status(201).json({ data })
})

estate.post("/estate/:id/action", async (req: AuthRequest, res) => {
  const { organizationId, userId, membershipRole } = req.auth!
  const canPost = finance(membershipRole)
  const { action, ownerId, notes, end, email } = z
    .object({
      action: z.enum([
        "Approve",
        "Reject",
        "Start",
        "Resolve",
        "Pay",
        "Renew",
        "End",
        "Assign",
        "Link buyer",
        "Run schedules",
      ]),
      ownerId: z.string().uuid().optional(),
      notes: z.string().trim().max(1000).optional(),
      end: z.string().date().optional(),
      email: z.string().email().optional(),
    })
    .parse(req.body)
  const id = String(req.params.id)
  if (action === "Run schedules" && canPost) {
    await scheduleEstate(organizationId)
    res.sendStatus(204)
    return
  }
  await db.$transaction(
    async (tx) => {
      if (action === "Link buyer" && canPost && email) {
        const buyer = await tx.buyerProfile.upsert({
          where: { organizationId_email: { organizationId, email: email.toLowerCase() } },
          update: {},
          create: { organizationId, email: email.toLowerCase() },
        })
        await tx.salesDeal.update({
          where: { id, organizationId, buyerProfileId: null, status: { in: ["Booked", "AgreementExecuted"] } },
          data: { buyerProfileId: buyer.id },
        })
      } else {
        const item = await tx.estateItem.findFirstOrThrow({ where: { id, organizationId } })
        const { kind, status } = item,
          d = item.details as Details
        if (
          !canPost &&
          membershipRole !== "sales_manager" &&
          !(
            item.ownerId === userId &&
            ["Work order", "Inspection"].includes(kind) &&
            ["Start", "Resolve"].includes(action)
          )
        )
          throw new Conflict("Only assigned work can be updated")
        if ([...financial, "Lease", "Rent", "Transfer"].includes(kind as any) && !canPost)
          throw new Conflict("Finance access required")
        let change: Prisma.EstateItemUpdateInput = {}
        if (action === "Assign" && ownerId) {
          await tx.membership.findFirstOrThrow({ where: { organizationId, userId: ownerId, status: "active" } })
          change = { ownerId }
        } else if (action === "Approve" && status === "Pending") {
          const mapping: Record<string, string[]> = {
            "Vendor invoice": [d.category || "Construction", "Payables"],
            Payroll: ["Payroll", "Payables"],
            Expense: [d.category || "Other expense", "Bank"],
            Commission: ["Commission", "Payables"],
            Refund: ["Deposits", "Bank"],
            "Credit note": ["Sales", "Receivables"],
            Journal: [d.debit!, d.credit!],
          }
          const accounts = mapping[kind]
          if (accounts) await journal(tx, item, userId, accounts[0]!, accounts[1]!)
          if (kind === "Transfer" && item.dealId && item.buyerId)
            await tx.salesDeal.update({
              where: { id: item.dealId, organizationId, status: "AgreementExecuted" },
              data: { buyerProfileId: item.buyerId },
            })
          change = {
            status:
              kind === "Depreciation"
                ? "Active"
                : accounts
                  ? accounts[1] === "Payables"
                    ? "Payable"
                    : "Posted"
                  : "Approved",
          }
        } else if (action === "Reject" && status === "Pending") {
          change = { status: "Rejected" }
        } else if (action === "Pay" && ["Payable", "Due"].includes(status)) {
          if (kind === "Rent") await journal(tx, item, userId, "Bank", "Receivables", "receipt")
          else await journal(tx, item, userId, "Payables", "Bank", "payment")
          change = { status: "Paid" }
        } else if (action === "Start" && status === "Open") {
          change = { status: "In progress" }
        } else if (action === "Resolve" && ["Open", "In progress"].includes(status) && notes) {
          change = { status: "Resolved", details: { ...d, resolution: notes } }
          if (kind === "Work order" && item.parentId)
            await tx.estateItem.updateMany({
              where: {
                organizationId,
                id: item.parentId,
                buyerId: item.buyerId,
                kind: { in: ["Defect", "Complaint", "Warranty"] },
              },
              data: { status: "Resolved" },
            })
        } else if (action === "Renew" && kind === "Lease" && status === "Active" && end && end > (d.end || ""))
          change = { details: { ...d, end } }
        else if (action === "End" && status === "Active") change = { status: "Ended" }
        else throw new Conflict("Invalid transition or missing details")
        await tx.estateItem.update({
          where: { id, organizationId, updatedDate: item.updatedDate, status },
          data: change,
        })
      }
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorUserId: userId,
          entityId: id,
          action: "estate." + action,
          metadata: { notes: notes || "" },
        },
      })
    },
    { isolationLevel: "Serializable" },
  )
  res.sendStatus(204)
})
estate.post("/ledger/:id/reconcile", async (req: AuthRequest, res) => {
  const { organizationId, financial: canPost, userId } = access(req)
  if (!canPost) {
    res.sendStatus(403)
    return
  }
  const { bankReference, amount } = z
    .object({ bankReference: z.string().trim().min(1).max(180), amount: money })
    .parse(req.body)
  const row = await db.journal.findFirstOrThrow({
    where: {
      id: String(req.params.id),
      organizationId,
      reconciledAt: null,
      OR: [{ debit: "Bank" }, { credit: "Bank" }],
    },
  })
  if (Number(row.amount) !== amount) throw new Conflict("Amount mismatch")
  await db.$transaction([
    db.journal.update({
      where: { id: row.id, reconciledAt: null },
      data: { bankReference, reconciledAt: new Date() },
    }),
    db.auditEvent.create({
      data: { organizationId, actorUserId: userId, entityId: row.id, action: "bank.reconciled" },
    }),
  ])
  res.sendStatus(204)
})
