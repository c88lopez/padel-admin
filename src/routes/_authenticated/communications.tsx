import {
  createFileRoute,
  Link,
  Outlet,
  useLoaderData,
} from "@tanstack/react-router"
import {
  IconMessages,
  IconSend,
  IconSettings,
  IconTemplate,
  IconUsersGroup,
} from "@tabler/icons-react"
import { ensurePermission } from "@/lib/route-guards"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"

// WhatsApp and Telegram communications for Owners and Admins: the inbox,
// broadcasts, templates, customer groups and the settings. The organization turns the module on in Settings →
// Organización; until then the section only says so.
export const Route = createFileRoute("/_authenticated/communications")({
  beforeLoad: ({ context }) =>
    ensurePermission(context.user.role, "communications:manage"),
  component: CommunicationsLayout,
})

const tabs = [
  {
    to: "/communications/conversations",
    label: "Conversaciones",
    icon: IconMessages,
  },
  { to: "/communications/campaigns", label: "Envíos", icon: IconSend },
  { to: "/communications/templates", label: "Plantillas", icon: IconTemplate },
  { to: "/communications/groups", label: "Grupos", icon: IconUsersGroup },
  { to: "/communications/settings", label: "Ajustes", icon: IconSettings },
] as const

function CommunicationsLayout() {
  const enabled = useLoaderData({
    from: "/_authenticated",
    select: (d) => d.clubContext.communicationsEnabled,
  })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Comunicaciones"
        description="Mensajes de WhatsApp y Telegram con tus clientes: conversaciones, envíos, plantillas, grupos y la configuración del asistente y los recordatorios."
      />
      {enabled ? (
        <>
          <nav
            aria-label="Secciones de comunicaciones"
            className="flex flex-wrap gap-1 border-b"
          >
            {tabs.map((tab) => (
              <Link
                key={tab.to}
                to={tab.to}
                className="-mb-px flex items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                activeProps={{ className: "border-primary text-foreground" }}
              >
                <tab.icon className="size-4" />
                {tab.label}
              </Link>
            ))}
          </nav>
          <Outlet />
        </>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-2xl border p-6">
          <p className="text-sm">
            Las comunicaciones están desactivadas para la organización.
          </p>
          <Button asChild variant="secondary" size="sm">
            <Link to="/settings/organization">Activarlas en Configuración</Link>
          </Button>
        </div>
      )}
    </div>
  )
}
