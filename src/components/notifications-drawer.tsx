import { useMemo } from "react"
import { Link } from "@tanstack/react-router"
import {
  IconAlertTriangle,
  IconBell,
  IconMessageCircle,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
  DrawerTrigger,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import { cn } from "@/lib/utils"
import { useAppSettings } from "@/lib/app-settings"
import type { ConversationAttention } from "@/lib/conversations.functions"
import type { ClubProductRow } from "@/lib/inventory"

interface Notification {
  id: string
  name: string
  stock: number
  threshold: number
  tone: "warning" | "default"
}

export function NotificationsDrawer({
  products,
  conversations,
}: {
  products: ClubProductRow[]
  conversations: ConversationAttention
}) {
  const { notifications: prefs } = useAppSettings()
  const attention = prefs.inApp.conversations
    ? conversations
    : { count: 0, latest: [] }

  // Low-stock notifications are derived live from each item's own threshold, and
  // only shown when the in-app "Low stock" preference is on.
  const notifications = useMemo<Notification[]>(() => {
    if (!prefs.inApp.lowStock) return []
    return products
      .filter((item) => item.stock <= item.lowStockThreshold)
      .sort((a, b) => a.stock - b.stock)
      .map((item) => ({
        id: `low-stock-${item.id}`,
        name: item.name,
        stock: item.stock,
        threshold: item.lowStockThreshold,
        tone: "warning",
      }))
  }, [prefs.inApp.lowStock, products])

  const count = notifications.length + attention.count

  return (
    <Drawer direction="right">
      <DrawerTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8">
          <IconBell className="size-4" />
          {count > 0 && (
            <span className="absolute top-1 right-1 flex size-2 rounded-full bg-destructive ring-2 ring-background" />
          )}
          <span className="sr-only">
            {"Notificaciones"}
            {count > 0 ? ` (${count} sin leer)` : ""}
          </span>
        </Button>
      </DrawerTrigger>
      <SideDrawerContent>
        <DrawerHeader className="flex flex-row items-center justify-between">
          <DrawerTitle>Notificaciones</DrawerTitle>
          {count > 0 && (
            <span className="text-xs text-muted-foreground">
              {`${count} nuevas`}
            </span>
          )}
        </DrawerHeader>
        <div className="flex-1 overflow-y-auto px-4">
          {count === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sin notificaciones
            </p>
          ) : (
            <ul className="space-y-2">
              {attention.latest.map((c) => (
                <li key={`conversation-${c.id}`}>
                  <DrawerClose asChild>
                    <Link
                      to="/communications/conversations"
                      search={{ id: c.id }}
                      className="flex items-start gap-3 rounded-md border p-3 hover:bg-muted"
                    >
                      <span className="mt-0.5 text-primary">
                        <IconMessageCircle className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {`Conversación para atender: ${c.name}`}
                        </p>
                        {c.lastMessageText && (
                          <p className="line-clamp-2 text-sm text-muted-foreground">
                            {c.lastMessageText}
                          </p>
                        )}
                      </div>
                    </Link>
                  </DrawerClose>
                </li>
              ))}
              {attention.count > attention.latest.length && (
                <li>
                  <DrawerClose asChild>
                    <Link
                      to="/communications/conversations"
                      className="block rounded-md border p-3 text-sm text-muted-foreground hover:bg-muted"
                    >
                      {`Ver las ${attention.count} conversaciones para atender`}
                    </Link>
                  </DrawerClose>
                </li>
              )}
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className="flex items-start gap-3 rounded-md border p-3"
                >
                  <span
                    className={cn(
                      "mt-0.5",
                      n.tone === "warning"
                        ? "text-destructive"
                        : "text-muted-foreground"
                    )}
                  >
                    <IconAlertTriangle className="size-4" />
                  </span>
                  <div>
                    <p className="text-sm font-medium">
                      {`Stock bajo: ${n.name}`}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {`Solo quedan ${n.stock} (umbral ${n.threshold}).`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SideDrawerContent>
    </Drawer>
  )
}
