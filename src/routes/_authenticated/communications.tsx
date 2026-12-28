import {
  createFileRoute,
  Link,
  Outlet,
  useLoaderData,
} from "@tanstack/react-router"
import { ensurePermission } from "@/lib/route-guards"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"

// The organization's WhatsApp and Telegram communications, for Owners and
// Admins, whichever club is active. Each page is its own entry in the
// sidebar's Comunicaciones group (navigation.ts). The organization turns the
// module on in Settings → Organización; until then its pages only say so.
export const Route = createFileRoute("/_authenticated/communications")({
  beforeLoad: ({ context }) =>
    ensurePermission(context.user.role, "communications:manage"),
  component: CommunicationsLayout,
})

function CommunicationsLayout() {
  const enabled = useLoaderData({
    from: "/_authenticated",
    select: (d) => d.clubContext.communicationsEnabled,
  })
  if (enabled) return <Outlet />

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Comunicaciones"
        description="Mensajes de WhatsApp y Telegram con los clientes de la organización."
      />
      <div className="flex flex-col items-start gap-3 rounded-2xl border p-6">
        <p className="text-sm">
          Las comunicaciones están desactivadas para la organización.
        </p>
        <Button asChild variant="secondary" size="sm">
          <Link to="/settings/organization">Activarlas en Configuración</Link>
        </Button>
      </div>
    </div>
  )
}
