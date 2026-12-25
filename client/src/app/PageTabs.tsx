import { useOutletContext } from "react-router"
import type { ReactNode } from "react"

// Staff pages share their workspace navigation. Standalone forms may have no shell.
export function PageTabs() {
  return useOutletContext<{ tabs: ReactNode } | null>()?.tabs ?? null
}
