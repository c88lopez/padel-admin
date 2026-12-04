import { useEffect } from "react"
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useRouter,
} from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"
import { getSession } from "@/lib/auth.functions"
import { isPlayerRole } from "@/lib/users"
import { applyUiSettings, DEFAULT_UI_SETTINGS } from "@/lib/ui-settings"

// A Player's own pages: their schedule and profile. Staff go to the admin app.
export const Route = createFileRoute("/player")({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session || session.user.status === "archived") {
      throw redirect({ to: "/login" })
    }
    if (!isPlayerRole(session.user.role)) throw redirect({ to: "/" })
    return { user: session.user }
  },
  component: PlayerLayout,
})

const NAV = [
  { to: "/player", label: "Mi agenda" },
  { to: "/player/profile", label: "Mi perfil" },
] as const

function PlayerLayout() {
  const router = useRouter()
  const { user } = Route.useRouteContext()

  // No club here, so no club branding.
  useEffect(() => {
    applyUiSettings(DEFAULT_UI_SETTINGS)
  }, [])

  async function handleSignOut() {
    await authClient.signOut()
    await router.navigate({ to: "/login" })
  }

  return (
    <div className="min-h-svh bg-muted/40">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-4 px-4">
          <span className="truncate font-medium">{user.name}</span>
          <nav className="flex gap-1">
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: true }}
                className="rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={handleSignOut}
          >
            Cerrar sesión
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-2xl p-4 md:p-6">
        <Outlet />
      </main>
    </div>
  )
}
