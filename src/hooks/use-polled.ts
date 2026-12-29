import { useEffect, useState } from "react"

/**
 * A loader's value, then refreshed every `intervalMs` while the tab is
 * visible, and at once when it's shown again. A new loader value (navigation,
 * a page's own refresh) replaces it. `fetchNext` must be stable across
 * renders; one that fails or answers null keeps the last value.
 */
export function usePolled<T>(
  loaded: T,
  fetchNext: () => Promise<T | null>,
  intervalMs: number,
  enabled = true
): T {
  const [value, setValue] = useState(loaded)
  useEffect(() => setValue(loaded), [loaded])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let busy = false
    const refresh = async () => {
      // One at a time, so a slow answer can't replace a newer one.
      if (document.hidden || busy) return
      busy = true
      try {
        const next = await fetchNext()
        if (!cancelled && next !== null) setValue(next)
      } catch {
        // Kept as it was: the next tick, or a navigation, tries again.
      } finally {
        busy = false
      }
    }
    const timer = setInterval(() => void refresh(), intervalMs)
    const onVisible = () => void refresh()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [fetchNext, intervalMs, enabled])

  return value
}
