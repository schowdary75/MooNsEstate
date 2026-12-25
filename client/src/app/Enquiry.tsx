import { useState } from "react"
import { useParams } from "react-router"
import { useQuery } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, errorMessage } from "./api"
import { Field, useAction, useData, sources, options, values, idPhone } from "./desk"
import { Button } from "@/components/ui/button"

export function RequirementFields({ q = {}, projects = [] }: any) {
  return (
    <>
      <div className="pair">
        <Field label="Project" name="project" value={q.project} list="est-projects" />
        <datalist id="est-projects">
          {projects.map((p: any) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
        <Field label="Preferred location" name="location" value={q.location} list="est-places" />
        <datalist id="est-places">
          {projects.map((p: any) => (
            <option key={p.id} value={p.location} />
          ))}
        </datalist>
        <label>
          Property type
          <select name="type" defaultValue={q.type || ""}>
            <option value="">Any</option>
            {options(["Apartment", "Villa", "Plot", "Residential", "Commercial", "Office", "Retail", "House"])}
          </select>
        </label>
        <Field label="Budget" type="number" min={1} name="budget" value={q.budget} />
        <Field label="Purchase in days" type="number" min={0} name="days" value={q.days} />
        <label>
          Interest
          <select name="interest" defaultValue={q.interest}>
            {options(["Exploring", "Interested", "Ready"])}
          </select>
        </label>
      </div>
    </>
  )
}
export const reqs = (v: Record<string, string>) => ({
  project: v.project,
  location: v.location,
  type: v.type,
  budget: v.budget ? Number(v.budget) : undefined,
  days: v.days ? Number(v.days) : undefined,
  interest: v.interest,
})
export const handles = (v: Record<string, string>) =>
  Object.fromEntries(["instagram", "x", "snapchat"].map((k) => [k, v[k]?.trim().replace(/^@/, "") || undefined]))
export function SocialFields({ q = {} }: any) {
  return (
    <div className="pair">
      {["instagram", "x", "snapchat"].map((name) => (
        <Field
          key={name}
          name={name}
          value={q[name]}
          label={name === "x" ? "X username" : name === "instagram" ? "Instagram username" : "Snapchat username"}
        />
      ))}
    </div>
  )
}

export function NewLead({ leads, open, close }: any) {
  const projects = useData("projects")
  const [draft, set] = useState<Record<string, string>>({})
  const { run, pending } = useAction()
  const phone = idPhone(draft.phone),
    email = draft.email?.trim().toLowerCase(),
    name = draft.name?.trim().toLowerCase()
  const matches = leads
    .filter(
      (l: any) =>
        (phone.length >= 4 && idPhone(l.phoneE164 || l.leadPhoneNumber).includes(phone)) ||
        (name?.length >= 3 && l.leadName?.toLowerCase().includes(name)) ||
        (email?.length >= 3 && l.leadEmail?.toLowerCase().includes(email)),
    )
    .slice(0, 5)
  return (
    <form
      className="estate stack"
      onChange={(e) => set(values(e.currentTarget))}
      onSubmit={async (e) => {
        e.preventDefault()
        const v = values(e.currentTarget)
        if (!v.phone && !v.email) return toast.error("Enter a phone number or email")
        const result = await run(
          "leads",
          {
            leadName: v.name,
            leadAddress: v.address,
            leadEmail: v.email,
            leadPhoneNumber: v.phone,
            leadSource: v.source,
            priority: v.priority,
            notes: v.notes,
            consentStatus: v.consent ? "granted" : "unknown",
            requirements: { ...reqs(v), ...handles(v), campaign: v.campaign, team: v.team },
          },
          "Lead created",
        )
        if (result) open(result.data.id)
      }}
    >
      <Field label="Full name" name="name" required />
      <div className="pair">
        <Field label="Phone" type="tel" name="phone" />
        <Field label="Email" type="email" name="email" />
      </div>
      {matches.length > 0 && (
        <div className="stack panel enter">
          <b>Possible matches</b>
          <small>Open a record to check it. Matching phone or email adds an enquiry to the existing lead.</small>
          {matches.map((l: any) => (
            <button className="act" type="button" key={l.id} onClick={() => open(l.id)}>
              {l.leadName} · {l.leadPhoneNumber} · {l.leadEmail}
            </button>
          ))}
        </div>
      )}
      <div className="pair">
        <label>
          Source<select name="source">{options(sources)}</select>
        </label>
        <label>
          Priority<select name="priority">{options(["Medium", "Low", "High", "Urgent"])}</select>
        </label>
        <Field label="Property / mailing address" name="address" />
        <Field label="Campaign" name="campaign" />
        <Field label="Sales team" name="team" />
      </div>
      <RequirementFields projects={projects.data} />
      <SocialFields />
      <label>
        Enquiry notes
        <textarea name="notes" />
      </label>
      <div>
        <input type="checkbox" name="consent" id="new-consent" />{" "}
        <label style={{ display: "inline" }} htmlFor="new-consent">
          Customer agreed to follow-ups and ad measurement
        </label>
      </div>
      <div className="bar">
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <button disabled={pending} className="primary">
          Save enquiry
        </button>
      </div>
    </form>
  )
}

export function CapturePage() {
  const { id } = useParams()
  const [sent, set] = useState(false),
    [busy, wait] = useState(false)
  const [eventId] = useState(() => crypto.randomUUID())
  const url = "/capture/" + id
  const { data, isError } = useQuery({
    queryKey: ["capture", id],
    queryFn: async () => (await api.get(url)).data.data,
    retry: false,
  })
  return (
    <main className="estate min-h-screen bg-slate-50 px-4 py-10">
      <div className="panel stack mx-auto max-w-xl">
        <h3>MooNsEstate</h3>
        {sent ? (
          <h2>Thank you. Your enquiry was received.</h2>
        ) : !data ? (
          <p>{isError ? "This enquiry link is unavailable." : "Loading…"}</p>
        ) : (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const v = values(e.currentTarget)
              wait(true)
              try {
                await api.post(url, {
                  ...reqs(v),
                  eventId,
                  name: v.name,
                  phone: v.phone,
                  email: v.email,
                  message: v.notes,
                  companyWebsite: v.companyWebsite,
                  consent: !!v.consent,
                  gclid: new URLSearchParams(location.search).get("gclid") || undefined,
                })
                set(true)
              } catch (err) {
                toast.error(errorMessage(err))
              } finally {
                wait(false)
              }
            }}
          >
            <h2>{data.project || "Find your next property"}</h2>
            <Field name="name" label="Your name" required />
            <Field name="phone" type="tel" label="Phone with country code" required />
            <Field name="email" type="email" label="Email" />
            <input name="companyWebsite" hidden tabIndex={-1} autoComplete="off" />
            <RequirementFields q={{ project: data.project }} />
            <label>
              What are you looking for?
              <textarea name="notes" />
            </label>
            <div>
              <input type="checkbox" name="consent" id="ok" />{" "}
              <label style={{ display: "inline" }} htmlFor="ok">
                I agree to follow-up messages and sharing conversion data with the advertising platform for
                measurement.
              </label>
            </div>
            <button className="primary" disabled={busy}>
              Request a callback
            </button>
          </form>
        )}
      </div>
    </main>
  )
}

export function Campaigns({ members }: any) {
  const { data = [] } = useData("channels")
  const [key, show] = useState("")
  const { run, pending } = useAction()
  const [who, choose] = useState("")
  const rule = members.find((m: any) => m.id === who)?.routing || {}
  return (
    <div className="estate stack">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const v = values(e.currentTarget)
          const r = await run("channels", { ...v, webhook: v.mode === "Webhook" }, "Channel created")
          if (r) show(r.key || "")
        }}
      >
        <div className="pair">
          <label>
            Source<select name="source">{options(sources)}</select>
          </label>
          <label>
            Destination<select name="mode">{options(["Enquiry form", "Webhook"])}</select>
          </label>
          <Field label="Campaign name" name="campaign" required />
          <Field label="Project" name="project" />
        </div>
        <small>
          Use a form link as an ad destination. Webhooks accept Google lead forms or mapped JSON from your portal
          or CRM connector. Keep the key private.
        </small>
        <button disabled={pending} className="primary">
          Create channel
        </button>
      </form>
      {key && (
        <p className="panel">
          Copy this key now. It appears once.<code className="block break-all">{key}</code>
        </p>
      )}
      {data.map((c: any) => (
        <div className="bar line" key={c.id}>
          <span>
            <b>
              {c.source} · {c.campaign}
            </b>
            <small>{c.webhook ? "Secure webhook" : "Public enquiry form"}</small>
          </span>
          <button
            className="act"
            onClick={async () => {
              await navigator.clipboard.writeText(
                location.origin + (c.webhook ? "/api/capture/" : "/enquire/") + c.id,
              )
              toast.success("Link copied")
            }}
          >
            Copy URL
          </button>
          <button
            className="act"
            onClick={() => confirm("Disable this channel?") && run("channels/" + c.id, {}, "Disabled", "delete")}
          >
            Disable
          </button>
        </div>
      ))}
      <h3 className="line">Round-robin assignment</h3>
      <small>
        Matching specialists are first in rotation. Leave a field blank to match any buyer. Unavailable people are
        skipped.
      </small>
      <select aria-label="Sales member" value={who} onChange={(e) => choose(e.target.value)}>
        <option value="">Choose a salesperson</option>
        {members.map((m: any) => (
          <option key={m.id} value={m.id}>
            {m.user.username} · {m.role}
          </option>
        ))}
      </select>
      {who && (
        <form
          key={who}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const v = values(e.currentTarget)
            run(
              "routing/" + who,
              { ...v, available: !!v.available, min: v.min ? +v.min : undefined, max: v.max ? +v.max : undefined },
              "Routing saved",
              "put",
            )
          }}
        >
          <div>
            <input type="checkbox" name="available" id="avail" defaultChecked={rule.available !== false} />{" "}
            <label style={{ display: "inline" }} htmlFor="avail">
              Available for new leads
            </label>
          </div>
          <div className="pair">
            {["project", "location", "team", "min", "max"].map((k, i) => (
              <Field
                key={k}
                name={k}
                label={["Project", "Location", "Team", "Min budget", "Max budget"][i]}
                type={i > 2 ? "number" : "text"}
                value={rule[k]}
              />
            ))}
          </div>
          <button className="primary">Save routing</button>
        </form>
      )}
    </div>
  )
}
