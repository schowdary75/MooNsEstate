import { createHash } from "node:crypto"
import db from "../db/prisma.js"
import { integrationConfig } from "./integration-config.js"
import { sendWhatsApp, sendEmail } from "./providers.js"
import { dispatchMetaConversions } from "./meta-service.js"
import type { Lead, ConversionDispatch } from "@prisma/client"

const hash = (s: string) => createHash("sha256").update(s.trim().toLowerCase()).digest("hex")
type Config = Record<string, string>

export function googleBody(config: Config, lead: Lead, event: ConversionDispatch) {
  const data = event.payload as { currency?: string; value?: number }
  const { gclid } = (lead.requirements as { gclid?: string }) || {}
  const userIdentifiers = [
    ...(lead.leadEmail ? [{ emailAddress: hash(lead.leadEmail) }] : []),
    ...(lead.phoneE164 ? [{ phoneNumber: hash(lead.phoneE164) }] : []),
  ]
  return {
    destinations: [
      {
        operatingAccount: { accountType: "GOOGLE_ADS", accountId: config.customerId },
        productDestinationId: config[event.eventName],
      },
    ],
    encoding: "HEX",
    consent: { adUserData: "CONSENT_GRANTED" },
    events: [
      {
        transactionId: hash(event.eventId),
        eventTimestamp: event.createdDate.toISOString(),
        ...(gclid ? { adIdentifiers: { gclid } } : {}),
        ...(userIdentifiers.length ? { userData: { userIdentifiers } } : {}),
        ...(data.value !== undefined ? { conversionValue: data.value, currency: data.currency } : {}),
      },
    ],
  }
}
async function post(url: string, body: URLSearchParams | string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { method: "POST", body, headers, signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw new Error("Provider rejected request (" + response.status + ")")
  return response.json()
}
export async function dispatchGoogle(organizationId: string) {
  const config = await integrationConfig<Config>(organizationId, "google")
  if (!config?.customerId || !config.refreshToken || !config.clientId || !config.clientSecret)
    throw Object.assign(new Error("Connect Google Data Manager first"), { status: 409 })
  const { access_token } = await post(
    "https://oauth2.googleapis.com/token",
    new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: "refresh_token",
    }),
  )
  if (!access_token) throw new Error("Missing OAuth token")
  const events = await db.conversionDispatch.findMany({
    where: { organizationId, provider: "google", status: { in: ["queued", "failed"] }, attempts: { lt: 5 } },
    orderBy: { createdDate: "asc" },
    take: 100,
  })
  let sent = 0
  for (const event of events) {
    const lead = await db.lead.findFirst({
      where: { organizationId, id: event.leadId, deleted: false, consentStatus: "granted" },
    })
    if (!lead) {
      await db.conversionDispatch.updateMany({
        where: { id: event.id, status: event.status },
        data: { status: "cancelled" },
      })
      continue
    }
    if (!config[event.eventName]) continue
    const claim = await db.conversionDispatch.updateMany({
      where: { id: event.id, status: event.status, attempts: event.attempts },
      data: { status: "sending", attempts: { increment: 1 } },
    })
    if (!claim.count) continue
    try {
      const result = await post(
        "https://datamanager.googleapis.com/v1/events:ingest",
        JSON.stringify(googleBody(config, lead, event)),
        { Authorization: "Bearer " + access_token, "Content-Type": "application/json" },
      )
      if (!result.requestId) throw new Error("Missing request identifier")
      await db.conversionDispatch.update({
        where: { id: event.id },
        data: {
          status: "submitted",
          lastError: null,
          dispatchedAt: new Date(),
          payload: { ...(event.payload as object), requestId: result.requestId },
        },
      })
      sent++
    } catch {
      await db.conversionDispatch.update({
        where: { id: event.id },
        data: { status: "failed", lastError: "Check OAuth credentials and conversion action mapping" },
      })
    }
  }
  return sent
}

// Only tasks explicitly approved for sending are claimed. Ordinary reminders never send.
export async function sendDue() {
  const tasks = await db.followUp.findMany({
    where: {
      deleted: false,
      status: "pending",
      providerJobId: { startsWith: "approved:" },
      followUpDate: { lte: new Date() },
    },
    take: 100,
    orderBy: { followUpDate: "asc" },
  })
  for (const task of tasks) {
    const { organizationId, leadId, followUpType: channel } = task
    const lead = await db.lead.findFirst({ where: { organizationId, id: leadId, deleted: false } })
    const to = channel === "email" ? lead?.leadEmail : lead?.phoneE164
    const sub = await db.subscription.findFirst({ where: { organizationId }, orderBy: { createdDate: "desc" } })
    const blocked =
      !to ||
      !lead ||
      !["active", "trialing"].includes(sub?.status || "") ||
      lead.consentStatus !== "granted" ||
      lead.leadStatus === "Converted" ||
      (await db.suppressionEntry.findFirst({ where: { organizationId, channel, address: to } }))
    if (blocked || !to) {
      await db.followUp.updateMany({
        where: { id: task.id, status: "pending" },
        data: { status: "cancelled", failureReason: "Consent, address, lead or subscription unavailable" },
      })
      continue
    }
    const claim = await db.followUp.updateMany({
      where: { id: task.id, status: "pending", deleted: false, updatedDate: task.updatedDate },
      data: { status: "sending" },
    })
    if (!claim.count) continue
    try {
      const template = task.providerJobId!.slice(9)
      const config = await integrationConfig<Config>(organizationId, "nurture")
      const text = config?.[channel + "_" + template]
      if (!text) throw new Error("Template unavailable")
      let receipt: string
      if (channel === "whatsapp")
        receipt = (
          await sendWhatsApp({
            organizationId,
            to,
            templateName: text,
            templateLanguage: config?.language || "en_US",
          })
        ).providerMessageId
      else if (channel === "email")
        receipt = (await sendEmail({ organizationId, to, text, subject: template.replaceAll("_", " ") }))
          .providerMessageId
      else if (channel === "sms" && config?.twilioSid && config.twilioToken && config.twilioFrom) {
        const result = await post(
          "https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(config.twilioSid) + "/Messages.json",
          new URLSearchParams({ To: to, From: config.twilioFrom, Body: text }),
          {
            Authorization: "Basic " + Buffer.from(config.twilioSid + ":" + config.twilioToken).toString("base64"),
          },
        )
        receipt = result.sid
      } else throw new Error("Channel unavailable")
      if (!receipt) throw new Error("No receipt")
      await db.$transaction([
        db.followUp.update({
          where: { id: task.id },
          data: {
            status: "completed",
            completedAt: new Date(),
            providerJobId: receipt,
            outcome: "Submitted to provider",
          },
        }),
        db.activityEvent.create({
          data: { organizationId, leadId, type: "nurture.submitted", title: channel + " submitted · " + template },
        }),
      ])
    } catch {
      await db.followUp.update({
        where: { id: task.id },
        data: { status: "failed", failureReason: "Check provider status and approval before rescheduling" },
      })
    }
  }
}
export function startOutreach() {
  if (process.env.ESTATE_OUTREACH !== "enabled") return
  let busy = false
  setInterval(async () => {
    if (busy) return
    busy = true
    try {
      await sendDue()
      const orgs = await db.conversionDispatch.findMany({
        where: { status: { in: ["queued", "failed"] }, attempts: { lt: 5 } },
        distinct: ["organizationId", "provider"],
        select: { organizationId: true, provider: true },
      })
      for (const o of orgs) {
        const sub = await db.subscription.findFirst({
          where: { organizationId: o.organizationId, organization: { deleted: false } },
          orderBy: { createdDate: "desc" },
        })
        if (!sub || !["active", "trialing"].includes(sub.status)) continue
        try {
          await (o.provider === "google"
            ? dispatchGoogle(o.organizationId)
            : dispatchMetaConversions(o.organizationId))
        } catch {
          console.warn("Check conversion configuration", o.provider)
        }
      }
    } catch {
      console.warn("Outreach sweep failed")
    } finally {
      busy = false
    }
  }, 60000).unref()
}
