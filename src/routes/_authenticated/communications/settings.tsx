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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/errors"
import {
  BOT_DAILY_LIMIT,
  FAQ_MAX_LENGTH,
  REMINDER_HOURS,
  resolveSender,
} from "@/lib/communications"
import type {
  ClubCommunications,
  SenderMode,
  SenderSummary,
} from "@/lib/communications"
import {
  getCommunicationsSettings,
  updateClubCommunications,
  updateOrganizationFaq,
} from "@/lib/communications.functions"

// The active club's communications settings, and the organization's FAQ.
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
  onChange,
}: {
  id: string
  title: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch
        id={id}
        className="mt-0.5"
        checked={checked}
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
  const { organization, club, senders, reminderCost, botUsage } =
    Route.useLoaderData()
  const sender = resolveSender(club.senderMode, senders)
  const [clubFaq, setClubFaq] = useSavedText(club.faq)
  const [orgFaq, setOrgFaq] = useSavedText(organization.faq)
  const [hours, setHours] = useSavedText(String(club.reminderHoursBefore))
  const [limit, setLimit] = useSavedText(String(club.botDailyLimit))

  async function saveClub(
    patch: Partial<ClubCommunications>,
    message = "Ajustes guardados"
  ) {
    try {
      await updateClubCommunications({ data: patch })
      await router.invalidate()
      toast.success(message)
    } catch (error) {
      toast.error("No se pudieron guardar los ajustes", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
      await router.invalidate()
    }
  }

  async function saveOrgFaq() {
    if (orgFaq.trim() === organization.faq) return
    try {
      await updateOrganizationFaq({ data: { faq: orgFaq } })
      await router.invalidate()
      toast.success("Preguntas frecuentes guardadas")
    } catch (error) {
      toast.error("No se pudieron guardar las preguntas frecuentes", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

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
    void saveClub({ [field]: value })
  }

  return (
    <div className="flex flex-col gap-6">
      {!sender && (
        <div
          role="note"
          className="rounded-2xl border p-4 text-sm text-muted-foreground"
        >
          Este club todavía no tiene un número de WhatsApp: no se envía nada
          hasta que el equipo de la plataforma configure uno. Ya puedes preparar
          las plantillas, los grupos y estos ajustes.
        </div>
      )}

      <SettingsSectionList>
        <SettingsSection
          title="Este club"
          description="Activa las comunicaciones del club. Sin esto no se envía nada desde él."
        >
          <ToggleRow
            id="club-communications-enabled"
            title="Comunicaciones del club"
            description="Envíos, asistente y recordatorios por WhatsApp."
            checked={club.enabled}
            onChange={(enabled) =>
              void saveClub(
                { enabled },
                enabled
                  ? "Comunicaciones activadas en el club"
                  : "Comunicaciones desactivadas en el club"
              )
            }
          />
        </SettingsSection>

        <SettingsSection
          title="Número de WhatsApp"
          description="Desde qué número escribe el club. El de la organización lo comparten todos los clubes que lo eligen."
        >
          <SenderChoice
            mode={club.senderMode}
            senders={senders}
            onChange={(senderMode) =>
              void saveClub({ senderMode }, "Número guardado")
            }
          />
        </SettingsSection>

        <SettingsSection
          title="Asistente"
          description="Responde solo las preguntas de los clientes con la información de abajo. Si no sabe, pasa la conversación al club."
        >
          <div className="flex flex-col gap-4">
            <ToggleRow
              id="club-bot-enabled"
              title="Respuestas automáticas"
              description="El asistente contesta disponibilidad, horarios, precios y preguntas generales."
              checked={club.botEnabled}
              onChange={(botEnabled) => void saveClub({ botEnabled })}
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
                    club.botDailyLimit,
                    setLimit,
                    "botDailyLimit"
                  )
                }
                className="sm:max-w-32"
              />
              <p className="text-sm text-muted-foreground">
                Al llegar al límite, el asistente deja las conversaciones para
                el club hasta el día siguiente. Hoy respondió{" "}
                {botUsage.replies === 1 ? "1 vez" : `${botUsage.replies} veces`}{" "}
                de {botUsage.limit}.
              </p>
            </div>
          </div>
        </SettingsSection>

        <SettingsSection
          title="Preguntas frecuentes del club"
          description="Precios, horarios, cómo llegar, reglas del club: lo que el asistente puede responder sobre este club."
        >
          <Textarea
            aria-label="Preguntas frecuentes del club"
            rows={8}
            maxLength={FAQ_MAX_LENGTH}
            value={clubFaq}
            onChange={(e) => setClubFaq(e.target.value)}
            onBlur={() => {
              if (clubFaq.trim() !== club.faq)
                void saveClub(
                  { faq: clubFaq },
                  "Preguntas frecuentes guardadas"
                )
            }}
            placeholder={
              "¿Cuánto sale una hora de pista? $20.000 de lunes a viernes.\n¿Alquilan paletas? Sí, $3.000."
            }
          />
        </SettingsSection>

        <SettingsSection
          title="Preguntas frecuentes de la organización"
          description="Lo que vale para todos los clubes. El asistente lo usa junto con las de cada club."
        >
          <Textarea
            aria-label="Preguntas frecuentes de la organización"
            rows={6}
            maxLength={FAQ_MAX_LENGTH}
            value={orgFaq}
            onChange={(e) => setOrgFaq(e.target.value)}
            onBlur={() => void saveOrgFaq()}
          />
        </SettingsSection>

        <SettingsSection
          title="Recordatorios de reservas"
          description="Antes de cada reserva, el cliente recibe un mensaje para confirmar o cancelar. Su respuesta queda en la reserva."
        >
          <div className="flex flex-col gap-4">
            <ToggleRow
              id="club-reminders-enabled"
              title="Enviar recordatorios"
              description="Solo a reservas con un cliente que tenga teléfono."
              checked={club.remindersEnabled}
              onChange={(remindersEnabled) =>
                void saveClub({ remindersEnabled })
              }
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="reminder-hours">Horas antes de la reserva</Label>
              <Input
                id="reminder-hours"
                type="number"
                min={REMINDER_HOURS.min}
                max={REMINDER_HOURS.max}
                value={hours}
                disabled={!club.remindersEnabled}
                onChange={(e) => setHours(e.target.value)}
                onBlur={() =>
                  saveNumber(
                    hours,
                    REMINDER_HOURS,
                    club.reminderHoursBefore,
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

function SenderChoice({
  mode,
  senders,
  onChange,
}: {
  mode: SenderMode
  senders: { organization: SenderSummary | null; club: SenderSummary | null }
  onChange: (mode: SenderMode) => void
}) {
  const options: {
    mode: SenderMode
    title: string
    sender: SenderSummary | null
  }[] = [
    {
      mode: "organization",
      title: "El número de la organización",
      sender: senders.organization,
    },
    { mode: "club", title: "Un número propio del club", sender: senders.club },
  ]

  return (
    <RadioGroup
      value={mode}
      onValueChange={(value) => onChange(value as SenderMode)}
      className="flex flex-col gap-3"
    >
      {options.map((option) => (
        <div key={option.mode} className="flex items-start gap-3">
          <RadioGroupItem
            id={`sender-${option.mode}`}
            value={option.mode}
            className="mt-0.5"
          />
          <div>
            <Label
              htmlFor={`sender-${option.mode}`}
              className="text-sm font-medium"
            >
              {option.title}
            </Label>
            <p className="text-sm text-muted-foreground">
              {option.sender
                ? [option.sender.displayPhone, option.sender.label]
                    .filter(Boolean)
                    .join(" · ")
                : "Sin configurar"}
            </p>
          </div>
        </div>
      ))}
    </RadioGroup>
  )
}
