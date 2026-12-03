import { useEffect, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { IconDeviceDesktop, IconMoon, IconSun } from "@tabler/icons-react"
import type { Icon } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  SettingsSection,
  SettingsSectionList,
} from "@/components/settings-section"
import { cn } from "@/lib/utils"
import { useUiSettings } from "@/hooks/use-ui-settings"
import { errorMessage } from "@/lib/errors"
import {
  applyUiSettings,
  DEFAULT_UI_SETTINGS,
  FONT_SIZES,
} from "@/lib/ui-settings"
import type { ThemeMode, UiSettings } from "@/lib/ui-settings"
import { updateUiPreferences } from "@/lib/ui-settings.functions"

export const Route = createFileRoute("/_authenticated/settings/ui")({
  component: UiSettingsPage,
})

const themeOptions: {
  value: ThemeMode
  label: string
  icon: Icon
}[] = [
  { value: "light", label: "Claro", icon: IconSun },
  { value: "dark", label: "Oscuro", icon: IconMoon },
  {
    value: "system",
    label: "Sistema",
    icon: IconDeviceDesktop,
  },
]

const fontSizeLabels: Record<string, string> = {
  sm: "Pequeño",
  md: "Predeterminado",
  lg: "Grande",
  xl: "Muy grande",
}

function UiSettingsPage() {
  const router = useRouter()
  const saved = useUiSettings() ?? DEFAULT_UI_SETTINGS
  // Shown and applied at once; the layout's data catches up after the save.
  const [settings, setSettings] = useState<UiSettings>(saved)
  useEffect(() => setSettings(saved), [saved])

  async function save(next: UiSettings, request: Promise<unknown>) {
    setSettings(next)
    applyUiSettings(next)
    try {
      await request
    } catch (error) {
      toast.error("No se pudo guardar la apariencia", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
    // Reloads the session and club context: on success they now hold the new
    // values, on failure the saved ones come back.
    await router.invalidate()
  }

  function update(partial: Partial<Pick<UiSettings, "theme" | "fontSize">>) {
    void save(
      { ...settings, ...partial },
      updateUiPreferences({ data: partial })
    )
  }

  function resetDefaults() {
    const { theme, fontSize } = DEFAULT_UI_SETTINGS
    void save(
      { ...settings, theme, fontSize },
      updateUiPreferences({ data: { theme, fontSize } })
    )
    toast.success("Apariencia restablecida a los valores predeterminados")
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-medium">Interfaz</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Tu tema y tamaño de texto, solo para ti. El color lo elige cada club
            en General.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={resetDefaults}>
          Restablecer valores predeterminados
        </Button>
      </div>

      <SettingsSectionList>
        <SettingsSection
          title="Tema"
          description="Elige claro, oscuro o sigue tu sistema operativo."
        >
          <div className="grid grid-cols-3 gap-3 sm:max-w-md">
            {themeOptions.map((opt) => {
              const active = settings.theme === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => update({ theme: opt.value })}
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-lg border p-4 text-sm transition-colors hover:bg-muted",
                    active
                      ? "border-primary ring-2 ring-ring ring-offset-2 ring-offset-background"
                      : "border-border"
                  )}
                >
                  <opt.icon className="size-5" />
                  {opt.label}
                </button>
              )
            })}
          </div>
        </SettingsSection>

        <SettingsSection
          title="Tamaño de fuente"
          description="Escala el texto y el espaciado en toda la app."
        >
          <div className="grid grid-cols-4 gap-3 sm:max-w-md">
            {FONT_SIZES.map((size) => {
              const active = settings.fontSize === size.key
              return (
                <button
                  key={size.key}
                  type="button"
                  onClick={() => update({ fontSize: size.key })}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg border p-4 transition-colors hover:bg-muted",
                    active
                      ? "border-primary ring-2 ring-ring ring-offset-2 ring-offset-background"
                      : "border-border"
                  )}
                >
                  <span className="font-semibold" style={{ fontSize: size.px }}>
                    A
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {fontSizeLabels[size.key]}
                  </span>
                </button>
              )
            })}
          </div>
        </SettingsSection>
      </SettingsSectionList>
    </div>
  )
}
