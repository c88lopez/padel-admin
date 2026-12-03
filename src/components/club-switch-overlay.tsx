import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import type { CSSProperties } from "react"
import { accentColor } from "@/lib/ui-settings"
import { clubAvatarStyle, initialsFromName } from "@/lib/club-avatar"
import { cn } from "@/lib/utils"

const FADE_MS = 300

export interface ClubSwitchTarget {
  name: string
  accent: string | null
}

// Shown while the app switches to another club, in that club's colors: a tint
// and a sweeping band over the blurred page, its avatar in the middle and a
// progress bar on top. Stays mounted for FADE_MS after `target` clears, so it
// fades out the way it faded in. Portaled to <body> so the sidebar's own
// stacking context can't clip it.
export function ClubSwitchOverlay({
  target,
}: {
  target: ClubSwitchTarget | null
}) {
  const [shown, setShown] = useState(target)
  if (target && target !== shown) setShown(target)
  const closing = target === null && shown !== null

  useEffect(() => {
    if (!closing) return
    const timeout = setTimeout(() => setShown(null), FADE_MS)
    return () => clearTimeout(timeout)
  }, [closing])

  if (!shown) return null

  const style = {
    "--club-switch-color": accentColor(shown.accent).primary,
    animationDuration: `${FADE_MS}ms`,
  } as CSSProperties

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      style={style}
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[color-mix(in_oklch,var(--club-switch-color)_10%,transparent)] backdrop-blur-sm",
        closing
          ? "pointer-events-none animate-out fill-mode-forwards fade-out"
          : "animate-in fade-in"
      )}
    >
      {!closing && <span className="sr-only">Cambiando a {shown.name}</span>}
      <div className="club-switch-sweep" />
      <SwitchProgress done={closing} />
      <div
        aria-hidden
        className={cn(
          "duration-300",
          closing
            ? "animate-out fill-mode-forwards zoom-out-110"
            : "animate-in zoom-in-75"
        )}
      >
        <div
          style={clubAvatarStyle(shown.accent)}
          className="club-switch-logo flex size-16 items-center justify-center rounded-2xl text-xl font-bold shadow-lg"
        >
          {initialsFromName(shown.name)}
        </div>
      </div>
    </div>,
    document.body
  )
}

// There's no real progress to report, so the bar eases towards 85% while the
// club loads and fills the rest once it has.
function SwitchProgress({ done }: { done: boolean }) {
  const [started, setStarted] = useState(false)

  useEffect(() => {
    const frame = requestAnimationFrame(() => setStarted(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div
      aria-hidden
      className={cn(
        "absolute top-0 left-0 h-0.5 bg-[var(--club-switch-color)] shadow-[0_0_8px_var(--club-switch-color)]",
        done
          ? "w-full transition-[width] duration-200 ease-out"
          : cn(
              "transition-[width] duration-[3s] ease-[cubic-bezier(0.1,0.6,0.3,1)]",
              started ? "w-[85%]" : "w-0"
            )
      )}
    />
  )
}
