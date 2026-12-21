import { useEffect, useState } from "react"
import { getConversationAttention } from "@/lib/conversations.functions"
import type { ConversationAttention } from "@/lib/conversations.functions"

// How often an open page looks for conversations that need staff. The
// layout's loader only runs on navigation, and a hand-off has to show while
// someone sits on one page.
const REFRESH_MS = 30_000

/**
 * The active club's conversations needing attention: the layout loader's,
 * then refreshed while the tab is visible. A new loader value (navigation,
 * the inbox's own refresh) replaces it.
 */
export function useConversationAttention(
  loaded: ConversationAttention,
  // Whether this user has an inbox at all; without one nothing is polled.
  enabled: boolean
): ConversationAttention {
  const [attention, setAttention] = useState(loaded)
  useEffect(() => setAttention(loaded), [loaded])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const refresh = async () => {
      if (document.hidden) return
      try {
        const next = await getConversationAttention()
        if (!cancelled) setAttention(next)
      } catch {
        // Kept as it was: the next tick, or a navigation, tries again.
      }
    }
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    const onVisible = () => {
      if (!document.hidden) void refresh()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [enabled])

  return attention
}
