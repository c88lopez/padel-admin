import { createFileRoute } from "@tanstack/react-router"
import { IconMail } from "@tabler/icons-react"
import { ensurePermission } from "@/lib/route-guards"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  SettingsSection,
  SettingsSectionList,
} from "@/components/settings-section"
import { Switch } from "@/components/ui/switch"
import { DEFAULT_APP_SETTINGS } from "@/lib/app-settings"
import { useAppSettingsSection } from "@/hooks/use-app-settings-section"

export const Route = createFileRoute("/_authenticated/settings/notifications")({
  beforeLoad: ({ context }) =>
    ensurePermission(context.user.role, "settings:manage"),
  component: NotificationsSettingsPage,
})

function ToggleRow({
  title,
  description,
  checked,
  onChange,
  icon,
}: {
  title: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
  icon?: React.ReactNode
}) {
  return (
    <div className="flex items-start gap-3 border-b py-3 first:pt-0 last:border-b-0 last:pb-0">
      <Switch className="mt-0.5" checked={checked} onCheckedChange={onChange} />
      {icon && <span className="mt-0.5 text-muted-foreground">{icon}</span>}
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}

function NotificationsSettingsPage() {
  const {
    value: notifications,
    commit: update,
    replace,
  } = useAppSettingsSection("notifications")

  function reset() {
    replace(DEFAULT_APP_SETTINGS.notifications)
    toast.success(
      "Configuración de notificaciones restablecida a los valores predeterminados"
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-medium">Notificaciones</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Elige cómo y cuándo se notifica a jugadores y personal. Los mensajes
            de WhatsApp y Telegram a clientes, recordatorios incluidos, se
            configuran en Comunicaciones → Ajustes.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={reset}>
          Restablecer valores predeterminados
        </Button>
      </div>

      <SettingsSectionList>
        <SettingsSection
          title="Canales"
          description="Métodos de entrega para las notificaciones salientes."
        >
          <div className="flex flex-col">
            <ToggleRow
              title="Correo electrónico"
              description="Enviar notificaciones por correo electrónico."
              icon={<IconMail className="size-5" />}
              checked={notifications.channels.email}
              onChange={(checked) =>
                update({
                  channels: { ...notifications.channels, email: checked },
                })
              }
            />
          </div>
        </SettingsSection>

        <SettingsSection
          title="Eventos"
          description="Qué eventos de reserva activan una notificación."
        >
          <div className="flex flex-col">
            <ToggleRow
              title="Confirmaciones de reserva"
              description="Cuando se crea una reserva."
              checked={notifications.events.confirmations}
              onChange={(checked) =>
                update({
                  events: { ...notifications.events, confirmations: checked },
                })
              }
            />
            <ToggleRow
              title="Cancelaciones"
              description="Cuando se cancela una reserva."
              checked={notifications.events.cancellations}
              onChange={(checked) =>
                update({
                  events: { ...notifications.events, cancellations: checked },
                })
              }
            />
          </div>
        </SettingsSection>

        <SettingsSection
          title="Notificaciones en la app"
          description="Qué eventos aparecen en el menú de notificaciones."
        >
          <div className="flex flex-col">
            <ToggleRow
              title="Reservas"
              description="Reservas nuevas y actualizadas."
              checked={notifications.inApp.bookings}
              onChange={(checked) =>
                update({ inApp: { ...notifications.inApp, bookings: checked } })
              }
            />
            <ToggleRow
              title="Pagos"
              description="Actividad de ventas y pagos."
              checked={notifications.inApp.payments}
              onChange={(checked) =>
                update({ inApp: { ...notifications.inApp, payments: checked } })
              }
            />
            <ToggleRow
              title="Stock bajo"
              description="Cuando el inventario cae por debajo del umbral."
              checked={notifications.inApp.lowStock}
              onChange={(checked) =>
                update({ inApp: { ...notifications.inApp, lowStock: checked } })
              }
            />
            <ToggleRow
              title="Conversaciones que necesitan atención"
              description="Cuando el asistente pasa una conversación al club o un mensaje queda para el equipo."
              checked={notifications.inApp.conversations}
              onChange={(checked) =>
                update({
                  inApp: { ...notifications.inApp, conversations: checked },
                })
              }
            />
            <ToggleRow
              title="Sistema"
              description="Actualizaciones del producto y avisos de mantenimiento."
              checked={notifications.inApp.system}
              onChange={(checked) =>
                update({ inApp: { ...notifications.inApp, system: checked } })
              }
            />
          </div>
        </SettingsSection>
      </SettingsSectionList>
    </div>
  )
}
