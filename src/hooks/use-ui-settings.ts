import { useMemo } from "react"
import { useMatch } from "@tanstack/react-router"
import { resolveUiSettings } from "@/lib/ui-settings"
import type { UiSettings } from "@/lib/ui-settings"

/**
 * The signed-in user's UI settings in the active club: their own theme and
 * font size, the club's accent. Null outside the authenticated layout (the
 * login page), where the defaults apply. Works from the root shell too, since
 * it looks the layout's match up by id instead of reading the nearest one.
 */
export function useUiSettings(): UiSettings | null {
  const key = useMatch({
    from: "/_authenticated",
    shouldThrow: false,
    select: (m) => {
      const ctx = m.loaderData?.clubContext
      const accent = ctx?.clubs.find((c) => c.id === ctx.activeClubId)?.accent
      const ui = resolveUiSettings(m.context.user, accent)
      return `${ui.theme}|${ui.accent}|${ui.fontSize}`
    },
  })
  return useMemo(() => {
    if (!key) return null
    const [theme, accent, fontSize] = key.split("|")
    return resolveUiSettings({ theme, fontSize }, accent)
  }, [key])
}
