import { useEffect, useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { IconCheck } from "@tabler/icons-react"
import { toast } from "sonner"
import { SettingsSection } from "@/components/settings-section"
import { cn } from "@/lib/utils"
import { useUiSettings } from "@/hooks/use-ui-settings"
import { errorMessage } from "@/lib/errors"
import {
  ACCENT_COLORS,
  applyUiSettings,
  DEFAULT_UI_SETTINGS,
} from "@/lib/ui-settings"
import { updateClubAccent } from "@/lib/ui-settings.functions"

/** The active club's accent color, shown and applied before the save ends. */
export function useClubAccent() {
  const router = useRouter()
  const saved = useUiSettings() ?? DEFAULT_UI_SETTINGS
  const [accent, setAccent] = useState(saved.accent)
  useEffect(() => setAccent(saved.accent), [saved.accent])

  async function change(next: string) {
    setAccent(next)
    applyUiSettings({ ...saved, accent: next })
    try {
      await updateClubAccent({ data: { accent: next } })
    } catch (error) {
      toast.error("No se pudo guardar el color del club", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
    // Reloads the club context: on success it holds the new color, on failure
    // the saved one comes back.
    await router.invalidate()
  }

  return { accent, change }
}

export function ClubAccentSection({
  accent,
  onChange,
}: {
  accent: string
  onChange: (accent: string) => void
}) {
  return (
    <SettingsSection
      title="Color del club"
      description="Para todos los usuarios del club: se usa en la barra lateral, los botones principales, los resaltados y los estados activos."
    >
      <div className="flex flex-wrap gap-3">
        {ACCENT_COLORS.map((color) => {
          const active = accent === color.key
          return (
            <button
              key={color.key}
              type="button"
              title={color.label}
              aria-label={color.label}
              onClick={() => onChange(color.key)}
              className={cn(
                "flex size-10 items-center justify-center rounded-full transition-transform hover:scale-105",
                active &&
                  "ring-2 ring-ring ring-offset-2 ring-offset-background"
              )}
              style={{ backgroundColor: color.swatch }}
            >
              {active && <IconCheck className="size-5 text-white" stroke={3} />}
            </button>
          )
        })}
      </div>
    </SettingsSection>
  )
}
