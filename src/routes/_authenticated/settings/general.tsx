import { useEffect, useMemo, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { toast } from "sonner"
import { ensurePermission } from "@/lib/route-guards"
import { Button } from "@/components/ui/button"
import {
  SettingsSection,
  SettingsSectionList,
} from "@/components/settings-section"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DEFAULT_APP_SETTINGS, SALE_EDIT_WINDOWS } from "@/lib/app-settings"
import type { TimeFormat, WeekStart } from "@/lib/app-settings"
import { useAppSettingsSection } from "@/hooks/use-app-settings-section"
import { getClubContext, renameActiveClub } from "@/lib/clubs.functions"
import { errorMessage } from "@/lib/errors"
import { DEFAULT_UI_SETTINGS } from "@/lib/ui-settings"
import {
  ClubAccentSection,
  useClubAccent,
} from "@/components/club-accent-section"
import { PageHeader } from "@/components/page-header"

export const Route = createFileRoute("/_authenticated/settings/general")({
  beforeLoad: ({ context }) =>
    ensurePermission(context.user.role, "settings:manage"),
  loader: async () => {
    const ctx = await getClubContext()
    return { clubName: ctx.activeClubName ?? "" }
  },
  component: GeneralSettingsPage,
})

function buildTimeFormats(): { value: TimeFormat; label: string }[] {
  return [
    { value: "24h", label: "24 horas" },
    { value: "12h", label: "12 horas" },
  ]
}

function buildWeekStarts(): { value: WeekStart; label: string }[] {
  return [
    { value: "monday", label: "Lunes" },
    { value: "sunday", label: "Domingo" },
  ]
}

function GeneralSettingsPage() {
  const router = useRouter()
  const { clubName: savedClubName } = Route.useLoaderData()
  const {
    value: general,
    update,
    commit,
    flush,
    replace,
  } = useAppSettingsSection("general")
  const {
    value: sales,
    commit: commitSales,
    replace: replaceSales,
  } = useAppSettingsSection("sales")
  const timeFormats = useMemo(() => buildTimeFormats(), [])
  const weekStarts = useMemo(() => buildWeekStarts(), [])
  const { accent, change: changeAccent } = useClubAccent()

  // The club name lives on the club row (the sidebar shows it), apart from the
  // rest of the profile in club_settings.
  const [clubName, setClubName] = useState(savedClubName)
  useEffect(() => {
    setClubName(savedClubName)
  }, [savedClubName])

  async function saveClubName() {
    const trimmed = clubName.trim()
    if (!trimmed || trimmed === savedClubName) return
    try {
      await renameActiveClub({ data: { name: trimmed } })
      await router.invalidate()
      toast.success("Nombre del club actualizado")
    } catch (error) {
      toast.error("No se pudo actualizar el nombre del club", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
      setClubName(savedClubName)
    }
  }

  function reset() {
    replace(DEFAULT_APP_SETTINGS.general)
    replaceSales(DEFAULT_APP_SETTINGS.sales)
    if (accent !== DEFAULT_UI_SETTINGS.accent) {
      void changeAccent(DEFAULT_UI_SETTINGS.accent)
    }
    toast.success(
      "Configuración general restablecida a los valores predeterminados"
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        section
        title="General"
        description="El perfil de tu club, su color, las preferencias regionales y las ventas."
        action={
          <Button variant="outline" size="sm" onClick={reset}>
            Restablecer valores predeterminados
          </Button>
        }
      />

      <SettingsSectionList>
        <SettingsSection
          title="Perfil del club"
          description="Se muestra en toda la app, incluida la barra lateral."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="clubName">Nombre del club</Label>
              <Input
                id="clubName"
                value={clubName}
                onChange={(e) => setClubName(e.target.value)}
                onBlur={saveClubName}
                className="sm:max-w-sm"
              />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="address">Dirección</Label>
              <Input
                id="address"
                placeholder="Calle, ciudad, país"
                value={general.address}
                onChange={(e) => update({ address: e.target.value })}
                onBlur={flush}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="phone">Teléfono</Label>
              <Input
                id="phone"
                value={general.phone}
                onChange={(e) => update({ phone: e.target.value })}
                onBlur={flush}
                className="sm:max-w-sm"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">Correo electrónico</Label>
              <Input
                id="email"
                type="email"
                value={general.email}
                onChange={(e) => update({ email: e.target.value })}
                onBlur={flush}
                className="sm:max-w-sm"
              />
            </div>
          </div>
        </SettingsSection>

        <ClubAccentSection
          accent={accent}
          onChange={(next) => void changeAccent(next)}
        />

        <SettingsSection
          title="Regional"
          description="Controla el formato de fechas y horas en toda la app. La zona horaria se configura en Reservas."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label>Formato de hora</Label>
              <div className="grid grid-cols-2 gap-2 sm:max-w-xs">
                {timeFormats.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => commit({ timeFormat: opt.value })}
                    className={cn(
                      "rounded-md border px-3 py-2 text-sm transition-colors hover:bg-muted",
                      general.timeFormat === opt.value
                        ? "border-primary ring-2 ring-ring ring-offset-2 ring-offset-background"
                        : "border-border"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label>La semana empieza en</Label>
              <div className="grid grid-cols-2 gap-2 sm:max-w-xs">
                {weekStarts.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => commit({ weekStart: opt.value })}
                    className={cn(
                      "rounded-md border px-3 py-2 text-sm transition-colors hover:bg-muted",
                      general.weekStart === opt.value
                        ? "border-primary ring-2 ring-ring ring-offset-2 ring-offset-background"
                        : "border-border"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </SettingsSection>

        <SettingsSection
          title="Ventas"
          description="Cuánto tiempo después de registrar una venta se puede corregir su fecha y sus artículos."
        >
          <div className="flex flex-col gap-2 sm:max-w-xs">
            <Label htmlFor="saleEditWindow">Plazo para editar ventas</Label>
            <Select
              value={String(sales.editWindowHours)}
              onValueChange={(v) => commitSales({ editWindowHours: Number(v) })}
            >
              <SelectTrigger id="saleEditWindow">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SALE_EDIT_WINDOWS.map((w) => (
                  <SelectItem key={w.hours} value={String(w.hours)}>
                    {w.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </SettingsSection>
      </SettingsSectionList>
    </div>
  )
}
