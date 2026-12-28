import { useEffect, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { toast } from "sonner"
import { ensurePermission } from "@/lib/route-guards"
import {
  SettingsSection,
  SettingsSectionList,
} from "@/components/settings-section"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { PHONE_COUNTRIES, senderLabel } from "@/lib/communications"
import type { PhoneCountry } from "@/lib/communications"
import { errorMessage } from "@/lib/errors"
import {
  getOrganizationName,
  renameOrganization,
} from "@/lib/organizations.functions"
import {
  getOrganizationCommunications,
  setCommunicationsEnabled,
  setPhoneCountry,
} from "@/lib/communications.functions"

// The organization's own settings: its name and whether it uses WhatsApp
// communications. Its address (the slug in the host) changes only through the
// platform API.
export const Route = createFileRoute("/_authenticated/settings/organization")({
  beforeLoad: ({ context }) =>
    ensurePermission(context.user.role, "users:manage"),
  loader: async () => ({
    name: await getOrganizationName(),
    communications: await getOrganizationCommunications(),
  }),
  component: OrganizationSettingsPage,
})

function OrganizationSettingsPage() {
  const router = useRouter()
  const { name: savedName, communications } = Route.useLoaderData()
  const [name, setName] = useState(savedName)
  useEffect(() => {
    setName(savedName)
  }, [savedName])

  async function saveName() {
    const trimmed = name.trim()
    if (!trimmed || trimmed === savedName) {
      setName(savedName)
      return
    }
    try {
      await renameOrganization({ data: { name: trimmed } })
      await router.invalidate()
      toast.success("Nombre de la organización actualizado")
    } catch (error) {
      toast.error("No se pudo actualizar el nombre de la organización", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
      setName(savedName)
    }
  }

  async function toggleCommunications(enabled: boolean) {
    try {
      await setCommunicationsEnabled({ data: { enabled } })
      await router.invalidate()
      toast.success(
        enabled ? "Comunicaciones activadas" : "Comunicaciones desactivadas"
      )
    } catch (error) {
      toast.error("No se pudo cambiar la configuración", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  async function saveCountry(defaultCountry: PhoneCountry) {
    try {
      await setPhoneCountry({ data: { defaultCountry } })
      await router.invalidate()
      toast.success("País de los teléfonos guardado")
    } catch (error) {
      toast.error("No se pudo cambiar la configuración", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-lg font-medium">Organización</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          La organización reúne todos tus clubes y usuarios.
        </p>
      </div>

      <SettingsSectionList>
        <SettingsSection
          title="Perfil de la organización"
          description="Se muestra al iniciar sesión."
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="organizationName">Nombre de la organización</Label>
            <Input
              id="organizationName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              className="sm:max-w-sm"
            />
          </div>
        </SettingsSection>
        <SettingsSection
          title="Comunicaciones"
          description="Mensajes de WhatsApp a los clientes: envíos, asistente y recordatorios de reservas, para todos los clubes. Se configuran en Comunicaciones → Ajustes."
        >
          <div className="flex items-center gap-3">
            <Switch
              id="organizationCommunications"
              checked={communications.enabled}
              onCheckedChange={(enabled) => void toggleCommunications(enabled)}
            />
            <Label htmlFor="organizationCommunications">
              Usar comunicaciones por WhatsApp y Telegram
            </Label>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {communications.senders.length > 0
              ? `${communications.senders.length === 1 ? "Número" : "Números"} de WhatsApp: ${communications.senders.map(senderLabel).join(", ")}.`
              : "La organización todavía no tiene un número de WhatsApp. Lo configura el equipo de la plataforma."}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {communications.telegramBot
              ? `Bot de Telegram: @${communications.telegramBot}. Los clientes que lo vinculan reciben los mensajes por Telegram.`
              : "La organización todavía no tiene un bot de Telegram. Lo configura el equipo de la plataforma."}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Label htmlFor="phoneCountry">País de los teléfonos</Label>
            <Select
              value={communications.defaultCountry}
              onValueChange={(value) => void saveCountry(value as PhoneCountry)}
            >
              <SelectTrigger id="phoneCountry" className="sm:max-w-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PHONE_COUNTRIES.map((country) => (
                  <SelectItem key={country.code} value={country.code}>
                    {country.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">
              Los teléfonos de clientes guardados sin código de país se leen
              como de este país. Los de otro país necesitan su código (por
              ejemplo +598).
            </p>
          </div>
        </SettingsSection>
      </SettingsSectionList>
    </div>
  )
}
