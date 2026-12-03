import {
  createFileRoute,
  Link,
  Outlet,
  useRouteContext,
} from "@tanstack/react-router"
import {
  IconBell,
  IconBox,
  IconBuilding,
  IconBuildingStore,
  IconCalendarCog,
  IconLayoutGrid,
  IconMapPin,
  IconPalette,
  IconUsers,
} from "@tabler/icons-react"
import type { Icon } from "@tabler/icons-react"
import { can } from "@/lib/permissions"
import type { Permission } from "@/lib/permissions"

export const Route = createFileRoute("/_authenticated/settings")({
  component: SettingsLayout,
})

interface NavItem {
  to: string
  label: string
  icon: Icon
  permission?: Permission
}

// Grouped by what a setting applies to, so it's clear whether a change
// affects only the active club, every club of the organization, or just the
// signed-in user.
const navGroups: { id: string; title: string; items: NavItem[] }[] = [
  {
    id: "club",
    title: "Club",
    items: [
      {
        to: "/settings/general",
        label: "General",
        icon: IconBuildingStore,
        permission: "settings:manage",
      },
      {
        to: "/settings/activities",
        label: "Actividades",
        icon: IconLayoutGrid,
        permission: "settings:manage",
      },
      {
        to: "/settings/spaces",
        label: "Espacios",
        icon: IconMapPin,
        permission: "settings:manage",
      },
      {
        to: "/settings/reservations",
        label: "Reservas",
        icon: IconCalendarCog,
        permission: "settings:manage",
      },
      {
        to: "/settings/notifications",
        label: "Notificaciones",
        icon: IconBell,
        permission: "settings:manage",
      },
    ],
  },
  {
    id: "organization",
    title: "Organización",
    items: [
      {
        to: "/settings/organization",
        label: "General",
        icon: IconBuilding,
        permission: "users:manage",
      },
      {
        to: "/settings/users",
        label: "Usuarios",
        icon: IconUsers,
        permission: "users:manage",
      },
      {
        to: "/settings/catalog",
        label: "Catálogo",
        icon: IconBox,
        permission: "catalog:manage",
      },
    ],
  },
  {
    id: "personal",
    title: "Personal",
    items: [{ to: "/settings/ui", label: "Interfaz", icon: IconPalette }],
  },
]

function SettingsLayout() {
  const { user } = useRouteContext({ from: "/_authenticated" })
  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.permission || can(user.role, item.permission)
      ),
    }))
    .filter((group) => group.items.length > 0)

  return (
    <div className="flex h-full flex-col gap-6">
      <div className="shrink-0">
        <h1 className="text-2xl font-semibold">Configuración</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Administra tu club, tu organización y tus preferencias.
        </p>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-6 md:flex-row md:gap-10">
        <nav className="flex shrink-0 flex-col gap-4 md:w-48 md:gap-6">
          {visibleGroups.map((group) => (
            <div
              key={group.id}
              role="group"
              aria-labelledby={`settings-group-${group.id}`}
              className="flex flex-col gap-1"
            >
              <div
                id={`settings-group-${group.id}`}
                className="px-3 text-xs font-medium text-muted-foreground"
              >
                {group.title}
              </div>
              <div className="flex flex-wrap gap-1 md:flex-col">
                {group.items.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    activeProps={{
                      className: "bg-muted text-foreground",
                    }}
                  >
                    <item.icon className="size-4" />
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-2">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
