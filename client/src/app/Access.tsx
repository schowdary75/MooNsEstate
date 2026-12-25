import { PageTabs } from "./PageTabs"
import { useSearchParams } from "react-router"
import { LockKeyhole, ShieldCheck, UsersRound } from "lucide-react"
import { useAction, useData } from "./desk"
import { useAuth } from "./auth"
import { ModulePage } from "./ModulePage"
import { modules } from "./modules"

type Role = { id: string; name: string; label: string; permissions: string[]; adjustable: string[] }
type Member = {
  id: string
  role: string
  userId: string
  user: { firstName: string; lastName: string; username: string }
}
const actions = [
  ["Sales", "leads.write", "Edit leads & follow-ups"],
  ["Sales", "deals.write", "Create offers & reservations"],
  ["Sales", "deals.execute", "Approve and close sales"],
  ["Inventory", "properties.write", "Edit projects & properties"],
  ["Inventory", "inventory.manage", "Import plans & manage units"],
  ["Communications", "communications.send", "Send messages"],
  ["Communications", "meta.sync", "Sync advertising platforms"],
  ["Finance", "collections.manage", "Record collections"],
]
const team = ["sales_manager", "marketing_manager", "agent", "finance", "read_only"]
export default function Access() {
  const [params] = useSearchParams()
  const mode =
    params.get("view") === "members"
      ? "Members"
      : params.get("view") === "legacy"
        ? "Legacy roles"
        : "Permissions"
  const { user } = useAuth()
  const roles = useData<Role[]>("roles")
  const members = useData<Member[]>("memberships")
  const { run, pending } = useAction()
  const list = team.flatMap((n) => roles.data?.filter((r) => r.name === n) || [])
  if (roles.isError || members.isError) return <p role="alert">Could not load team access.</p>
  return (
    <section className="space-y-5">
      {mode !== "Legacy roles" && <header className="page-line"><h2>Team access</h2>
        <PageTabs /></header>}
      {mode === "Permissions" ? (
        <div className="bg-white border rounded-xl overflow-hidden shadow-sm">
          <div className="flex gap-3 items-center border-b p-5">
            <ShieldCheck size={20} />
            <div>
              <h3 className="font-semibold">Role permissions</h3>
              <p className="text-sm text-muted-foreground">
                Changes apply to all members with that role. Locked actions are outside the role’s allowed
                access.
              </p>
            </div>
          </div>
          {roles.isPending ? (
            <p className="p-6">Loading permissions…</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left px-5 py-4 min-w-48">Action</th>
                    {list.map((r) => (
                      <th className="px-4 py-3 font-medium min-w-28" key={r.id}>
                        {r.label}
                        <span className="block text-xs font-normal text-muted-foreground mt-1">
                          {members.data?.filter((m) => m.role === r.name).length || 0} members
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                {actions.map(([group, key, label], i) => (
                  <tbody key={key}>
                    {actions[i - 1]?.[0] !== group && (
                      <tr>
                        <th
                          colSpan={list.length + 1}
                          className="bg-zinc-50 px-5 py-2 text-left text-[11px] uppercase tracking-widest text-zinc-500 border-y"
                        >
                          {group}
                        </th>
                      </tr>
                    )}
                    <tr className="border-b last:border-none hover:bg-zinc-50/70 transition-colors">
                      <td className="px-5 py-3 font-medium">{label}</td>
                      {list.map((role) => (
                        <td className="text-center p-2" key={role.id}>
                          {role.adjustable.includes(key) ? (
                            <button
                              type="button"
                              role="switch"
                              aria-label={role.label + " · " + label}
                              aria-checked={role.permissions.includes(key)}
                              disabled={pending || roles.isFetching}
                              className="access-switch"
                              onClick={() =>
                                run(
                                  "roles/" + role.id + "/actions",
                                  { key, enabled: !role.permissions.includes(key) },
                                  "Updated " + role.label,
                                  "patch",
                                )
                              }
                            >
                              <span />
                            </button>
                          ) : (
                            <LockKeyhole aria-label="Locked" size={14} className="inline text-zinc-400" />
                          )}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                ))}
              </table>
            </div>
          )}
        </div>
      ) : mode === "Members" ? (
        <div className="bg-white border rounded-xl divide-y shadow-sm">
          <h3 className="font-semibold p-5 flex items-center gap-2">
            <UsersRound size={18} />
            Workspace members
          </h3>
          {members.data?.map((m) => (
            <div className="flex items-center flex-wrap gap-3 justify-between p-4" key={m.id}>
              <div>
                <b>{[m.user.firstName, m.user.lastName].filter(Boolean).join(" ") || m.user.username}</b>
                <p className="text-muted-foreground text-sm">{m.user.username}</p>
              </div>
              {team.includes(m.role) && m.userId !== user?.id ? (
                <select
                  className="border p-2 rounded-md"
                  aria-label={"Role for " + m.user.username}
                  disabled={pending}
                  value={m.role}
                  onChange={(e) =>
                    run("memberships/" + m.id, { role: e.target.value }, "Member role updated", "patch")
                  }
                >
                  {list.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-sm">{roles.data?.find((r) => r.name === m.role)?.label}</span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Historical role records. Use Permissions for active workspace access.
          </p>
          <ModulePage module={modules.find((m) => m.key === "roles")!} />
        </>
      )}
    </section>
  )
}
