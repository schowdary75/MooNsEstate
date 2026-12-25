import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type CSSProperties } from "react"
import { toast } from "sonner"
import { api, errorMessage } from "./api"
import "./desk.css"
export const sources = [
  "Manual",
  "Walk-in",
  "Phone call",
  "Website",
  "99acres",
  "Magicbricks",
  "Google",
  "Meta",
  "Facebook",
  "Instagram",
  "LinkedIn",
  "X",
  "Snapchat",
  "Referral",
  "Broker",
]
export const stages = [
  "New",
  "Attempting Contact",
  "Contacted",
  "Qualified",
  "Appointment",
  "Offer Made",
  "Converted",
  "Closed Lost",
]
const colors = ["#4653da", "#a1560a", "#1168b2", "#117553", "#7840bc", "#9a4d18", "#027548", "#bc3457"]
export const tone = (name: string) => {
  const color =
    {
      Available: "#057458",
      Reserved: "#4355bb",
      Booked: "#954a0a",
      Sold: "#ba3257",
      Hold: "#7842b4",
      Blocked: "#43516a",
    }[name] ||
    colors[stages.indexOf(name)] ||
    "#47556e"
  return { "--tone": color, "--tint": "color-mix(in srgb," + color + " 10%,white)" } as CSSProperties
}
export const stamp = (v: string) =>
  v
    ? new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "—"
export const money = (n: number, c = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: c, maximumFractionDigits: 2 }).format(n || 0)
export const options = (a: string[]) => a.map((x) => <option key={x}>{x}</option>)
export const values = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>
export function Field({ name, label, type = "text", value, required = false, list, placeholder, min, step }: any) {
  return (
    <label>
      {label}
      <input {...{ name, type, required, list, placeholder, min, step }} defaultValue={value} />
    </label>
  )
}
export function useData<T = any>(url: string, enabled = true) {
  return useQuery<T>({
    queryKey: ["estate", url],
    enabled,
    refetchInterval: 30000,
    queryFn: async () => (await api.get("/v1/" + url)).data.data,
  })
}
export function useAction() {
  const qc = useQueryClient()
  const [pending, set] = useState(false)
  const run = async (path: string, body: any = {}, msg = "Saved", method = "post") => {
    if (pending) return
    set(true)
    try {
      const r = await api({ url: "/v1/" + path, method, data: body })
      if (msg) toast.success(r.data?.repeat ? "Enquiry added to existing lead" : msg)
      void qc.invalidateQueries()
      return r.data || true
    } catch (e) {
      toast.error((e as any).response?.data?.details?.[0]?.message || errorMessage(e))
    } finally {
      set(false)
    }
  }
  return { pending, run }
}
export const idPhone = (s: string) => {
  let n = String(s || "").replace(/\D/g, "")
  return String(s).trim().startsWith("+")
    ? n
    : n.startsWith("00")
      ? n.slice(2)
      : n.length === 11 && n.startsWith("0")
        ? "91" + n.slice(1)
        : n.length === 10
          ? "91" + n
          : n
}
export function score(l: any) {
  const q = l.requirements || {}
  return (
    (q.interest === "Ready" ? 40 : q.interest === "Interested" ? 25 : 5) +
    (q.budget ? 25 : 0) +
    (q.days != null && q.days <= 30 ? 25 : q.days <= 90 ? 15 : 0) +
    (q.project || q.type ? 10 : 0)
  )
}
export function age(l: any, tz: string, now = Date.now()) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
  const day = (d: number) => {
    const parts = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]))
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day)
  }
  return Math.round((day(now) - day(Date.parse(l.createdDate))) / 86400000)
}
export const closed = (l: any) => ["Converted", "Closed Lost", "Lost"].includes(l.leadStatus)
export const contacted = (l: any) =>
  !!l.firstRespondedAt ||
  ["Contacted", "Appointment", "Qualified", "Offer Made", "Converted"].includes(l.leadStatus)
export const missed = (l: any) => !closed(l) && !contacted(l) && Date.parse(l.firstResponseDueAt) < Date.now()
