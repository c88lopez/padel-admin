import { useEffect, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { toast } from "sonner"
import {
  SettingsSection,
  SettingsSectionList,
} from "@/components/settings-section"
import { CostEstimate } from "@/components/cost-estimate"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/page-header"
import { errorMessage } from "@/lib/errors"
import {
  BOT_DAILY_LIMIT,
  FAQ_MAX_LENGTH,
  REMINDER_HOURS,
  senderLabel,
} from "@/lib/communications"
import type { OrganizationCommunications } from "@/lib/communications"
import {
  getCommunicationsSettings,
  updateClubFaq,
  updateCommunicationsSettings,
} from "@/lib/communications.functions"

// The organization's communications settings, and each club's FAQ.
// Each control saves on its own: switches on change, text and numbers on blur.
export const Route = createFileRoute("/_authenticated/communications/settings")(
  {
    loader: () => getCommunicationsSettings(),
    component: CommunicationsSettingsPage,
  }
)

function ToggleRow({
  id,
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string
  title: string
  description: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch
        id={id}
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      <div>
        <Label htmlFor={id} className="text-sm font-medium">
          {title}
        </Label>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}

/** A text kept locally while typing and saved on blur when it changed. */
function useSavedText(saved: string) {
  const [value, setValue] = useState(saved)
  useEffect(() => setValue(saved), [saved])
  return [value, setValue] as const
}

function clamp(text: string, { min, max }: { min: number; max: number }) {
  const n = Number.parseInt(text, 10)
  return Number.isNaN(n) ? null : Math.min(max, Math.max(min, n))
}

function CommunicationsSettingsPage() {
  const router = useRouter()
  const {
    organization,
    clubs,
    senders,
    reminderCost,
    reminderWarnings,
    botUsage,
  } = Route.useLoaderData()
  const [hours, setHours] = useSavedText(
    String(organization.reminderHoursBefore)
  )
  const [limit, setLimit] = useSavedText(String(organization.botDailyLimit))

  async function save(action: () => Promise<unknown>, message: string) {
    try {
      await action()
      toast.success(message)
    } catch (error) {
      toast.error("No se pudieron guardar los ajustes", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
    await router.invalidate()
  }

  const saveSettings = (
    patch: Partial<OrganizationCommunications>,
    message = "Ajustes guardados"
  ) => save(() => updateCommunicationsSettings({ data: patch }), message)

  function saveNumber(
    text: string,
    bounds: { min: number; max: number },
    current: number,
    reset: (value: string) => void,
    field: "reminderHoursBefore" | "botDailyLimit"
  ) {
    const value = clamp(text, bounds)
    if (value === null || value === current) {
      reset(String(current))
      return
    }
    reset(String(value))
    void saveSettings({ [field]: value })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Ajustes de comunicaciones"
        description="Los números, el asistente y los recordatorios: valen para todos los clubes de la organización."
      />
      {senders.length === 0 && (
        <div
          role="note"
          className="rounded-2xl border p-4 text-sm text-muted-foreground"
        >
          La organización todavía no tiene un número de WhatsApp: por ahí no se
          envía nada hasta que el equipo de la plataforma configure uno. Ya
          puedes preparar las plantillas, los grupos y estos ajustes.
        </div>
      )}

      <SettingsSectionList>
        {senders.length > 0 && (
          <SettingsSection
            title={
              senders.length === 1
                ? "Número de WhatsApp"
                : "Números de WhatsApp"
            }
            description="Desde dónde se escribe a los clientes. En el número de un club, el asistente contesta por ese club, y por los otros si le preguntan."
          >
            <ul className="flex flex-col gap-1 text-sm">
              {senders.map((sender) => (
                <li key={sender.id}>
                  {[senderLabel(sender), sender.label]
                    .filter(Boolean)
                    .join(" · ")}
                </li>
              ))}
            </ul>
          </SettingsSection>
        )}

        <SettingsSection
          title="Asistente"
          description="Responde solo las preguntas de los clientes con la información de abajo. Si no sabe, pasa la conversación al equipo."
        >
          <div className="flex flex-col gap-4">
            <ToggleRow
              id="bot-enabled"
              title="Respuestas automáticas"
              description="El asistente contesta disponibilidad, horarios, precios y preguntas generales."
              checked={organization.botEnabled}
              onChange={(botEnabled) => void saveSettings({ botEnabled })}
            />
            <ToggleRow
              id="bot-can-book"
              title="Reservar sin intervención del equipo"
              description="Cuando un cliente conocido acepta un horario libre, el asistente crea la reserva y se la confirma. Desactivado, pasa el pedido al equipo."
              checked={organization.botCanBook}
              disabled={!organization.botEnabled}
              onChange={(botCanBook) => void saveSettings({ botCanBook })}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="bot-daily-limit">Respuestas por día</Label>
              <Input
                id="bot-daily-limit"
                type="number"
                min={BOT_DAILY_LIMIT.min}
                max={BOT_DAILY_LIMIT.max}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                onBlur={() =>
                  saveNumber(
                    limit,
                    BOT_DAILY_LIMIT,
                    organization.botDailyLimit,
                    setLimit,
                    "botDailyLimit"
                  )
                }
                className="sm:max-w-32"
              />
              <p className="text-sm text-muted-foreground">
                Al llegar al límite, el asistente deja las conversaciones para
                el equipo hasta el día siguiente. Hoy respondió{" "}
                {botUsage.replies === 1 ? "1 vez" : `${botUsage.replies} veces`}{" "}
                de {botUsage.limit}.
              </p>
            </div>
          </div>
        </SettingsSection>

        <SettingsSection
          title="Preguntas frecuentes"
          description="Lo que el asistente puede responder: lo general vale para todos los clubes, y cada uno suma lo suyo (precios, horarios, cómo llegar)."
        >
          <div className="flex flex-col gap-6">
            <FaqField
              id="faq-organization"
              label="Toda la organización"
              saved={organization.faq}
              onSave={(faq) =>
                void saveSettings({ faq }, "Preguntas frecuentes guardadas")
              }
            />
            {clubs.map((club) => (
              <FaqField
                key={club.id}
                id={`faq-${club.id}`}
                label={club.name}
                saved={club.faq}
                placeholder={
                  "¿Cuánto sale una hora de pista? $20.000 de lunes a viernes.\n¿Alquilan paletas? Sí, $3.000."
                }
                onSave={(faq) =>
                  void save(
                    () => updateClubFaq({ data: { clubId: club.id, faq } }),
                    "Preguntas frecuentes guardadas"
                  )
                }
              />
            ))}
          </div>
        </SettingsSection>

        <SettingsSection
          title="Recordatorios de reservas"
          description="Antes de cada reserva, el cliente recibe un mensaje para confirmar o cancelar. Su respuesta queda en la reserva."
        >
          <div className="flex flex-col gap-4">
            <ToggleRow
              id="reminders-enabled"
              title="Enviar recordatorios"
              description="Solo a reservas con un cliente que tenga teléfono."
              checked={organization.remindersEnabled}
              onChange={(remindersEnabled) =>
                void saveSettings({ remindersEnabled })
              }
            />
            {organization.remindersEnabled && reminderWarnings.length > 0 && (
              <ul
                role="note"
                className="flex flex-col gap-1 rounded-2xl border p-4 text-sm text-muted-foreground"
              >
                {reminderWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-col gap-2">
              <Label htmlFor="reminder-hours">Horas antes de la reserva</Label>
              <Input
                id="reminder-hours"
                type="number"
                min={REMINDER_HOURS.min}
                max={REMINDER_HOURS.max}
                value={hours}
                disabled={!organization.remindersEnabled}
                onChange={(e) => setHours(e.target.value)}
                onBlur={() =>
                  saveNumber(
                    hours,
                    REMINDER_HOURS,
                    organization.reminderHoursBefore,
                    setHours,
                    "reminderHoursBefore"
                  )
                }
                className="sm:max-w-32"
              />
            </div>
            <CostEstimate
              label="Costo mensual estimado de Meta"
              estimate={reminderCost}
              note={[
                `Calculado con las reservas de los últimos ${reminderCost.days} días.`,
                reminderCost.withoutReminder > 0 &&
                  `${reminderCost.withoutReminder} no tendrían recordatorio: sin cliente, sin teléfono válido o dado de baja.`,
                "Si el cliente escribió en las 24 horas previas, el recordatorio es gratis.",
              ]
                .filter(Boolean)
                .join(" ")}
            />
          </div>
        </SettingsSection>
      </SettingsSectionList>
    </div>
  )
}

/** One FAQ text, saved on blur when it changed. */
function FaqField({
  id,
  label,
  saved,
  placeholder,
  onSave,
}: {
  id: string
  label: string
  saved: string
  placeholder?: string
  onSave: (faq: string) => void
}) {
  const [value, setValue] = useSavedText(saved)
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        rows={6}
        maxLength={FAQ_MAX_LENGTH}
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (value.trim() !== saved) onSave(value.trim())
        }}
      />
    </div>
  )
}
