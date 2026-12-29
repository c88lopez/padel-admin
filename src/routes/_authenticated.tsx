import { useEffect, useMemo } from "react"
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"
import { TooltipProvider } from "@/components/ui/tooltip"
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"
import { AppSidebar } from "@/components/app-sidebar"
import { CommandPalette } from "@/components/command-palette"
import { NotificationsDrawer } from "@/components/notifications-drawer"
import {
  AssistantPanel,
  AssistantProvider,
  AssistantTrigger,
} from "@/components/assistant-panel"
import { getSession } from "@/lib/auth.functions"
import { getClubContext } from "@/lib/clubs.functions"
import { listClubProducts } from "@/lib/inventory.functions"
import { getAppSettings } from "@/lib/app-settings.functions"
import { getConversationAttention } from "@/lib/conversations.functions"
import {
  ConversationAttentionProvider,
  useConversationAttention,
} from "@/hooks/use-conversation-attention"
import { useAppSettings } from "@/lib/app-settings"
import { applyUiSettings } from "@/lib/ui-settings"
import { useUiSettings } from "@/hooks/use-ui-settings"
import { can, hasStaffAccess } from "@/lib/permissions"
import { navAccess } from "@/lib/navigation"

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session || session.user.status === "archived") {
      throw redirect({ to: "/login" })
    }
    if (!hasStaffAccess(session.user.role)) throw redirect({ to: "/player" })
    return { user: session.user }
  },
  loader: async () => ({
    products: await listClubProducts(),
    clubContext: await getClubContext(),
    appSettings: await getAppSettings(),
    conversationAttention: await getConversationAttention(),
  }),
  component: AuthenticatedLayout,
})

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext()
  const { products, clubContext, conversationAttention } = Route.useLoaderData()
  const access = useMemo(
    () => navAccess(user.role, clubContext.communicationsEnabled),
    [user.role, clubContext.communicationsEnabled]
  )

  const { notifications } = useAppSettings()
  const hasInbox =
    clubContext.communicationsEnabled && can(user.role, "communications:manage")
  const attention = useConversationAttention(conversationAttention, hasInbox)

  // The server renders the saved UI before first paint (see __root.tsx); this
  // keeps <html> in step on client-side changes: a club switch or a new
  // preference.
  const ui = useUiSettings()
  useEffect(() => {
    if (ui) applyUiSettings(ui)
  }, [ui])

  return (
    <TooltipProvider>
      <AssistantProvider>
        <SidebarProvider>
          <AppSidebar
            clubContext={clubContext}
            user={user}
            access={access}
            attentionCount={
              notifications.inApp.conversations ? attention.count : 0
            }
          />
          <main className="app-canvas flex h-svh min-w-0 flex-1 flex-col overflow-hidden">
            <header className="z-10 flex h-12 shrink-0 items-center gap-3 border-b bg-background px-4">
              <SidebarTrigger />
              <Separator orientation="vertical" />
              <CommandPalette
                activities={clubContext.activities}
                access={access}
              />
              <div className="ml-auto flex items-center gap-3">
                <AssistantTrigger />
                <NotificationsDrawer
                  products={products}
                  conversations={attention}
                />
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
              <ConversationAttentionProvider
                value={hasInbox ? attention : null}
              >
                <Outlet />
              </ConversationAttentionProvider>
            </div>
          </main>
        </SidebarProvider>
        <AssistantPanel />
      </AssistantProvider>
    </TooltipProvider>
  )
}
