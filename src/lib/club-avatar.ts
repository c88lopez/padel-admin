import type { CSSProperties } from "react"
import { accentColor } from "@/lib/ui-settings"

/** Up to two uppercase initials from a name ("Default Club" → "DC"). */
export function initialsFromName(name: string | undefined | null) {
  if (!name) return "?"
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase()
}

/** Background/foreground for a club's avatar in its own accent color. */
export function clubAvatarStyle(accent: string | null): CSSProperties {
  const color = accentColor(accent)
  return { backgroundColor: color.swatch, color: color.primaryForeground }
}
