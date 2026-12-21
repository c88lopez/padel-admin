import type { ReactNode } from "react"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as AppSettingsModule from "@/lib/app-settings"
import type { AppSettings } from "@/lib/app-settings"
import type { ConversationAttention } from "@/lib/conversations.functions"
import type { ClubProductRow } from "@/lib/inventory"
import { NotificationsDrawer } from "./notifications-drawer"

vi.mock("@/components/ui/drawer", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Drawer: Pass,
    DrawerTrigger: Pass,
    DrawerContent: Pass,
    DrawerHeader: Pass,
    DrawerTitle: Pass,
    DrawerClose: Pass,
  }
})

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    search,
  }: {
    children?: ReactNode
    to: string
    search?: { id?: string }
  }) => <a href={search?.id ? `${to}?id=${search.id}` : to}>{children}</a>,
}))

let settings: AppSettings
vi.mock("@/lib/app-settings", async (importOriginal) => {
  const actual = await importOriginal<typeof AppSettingsModule>()
  return { ...actual, useAppSettings: () => settings }
})

const { DEFAULT_APP_SETTINGS } =
  await vi.importActual<typeof AppSettingsModule>("@/lib/app-settings")

const handOff: ConversationAttention = {
  count: 1,
  latest: [
    {
      id: "conv-1",
      name: "Ana Gómez",
      lastMessageAt: new Date("2026-12-21T17:03:55Z"),
      lastMessageText: "El equipo del club te va a responder por acá.",
    },
  ],
}

const none: ConversationAttention = { count: 0, latest: [] }
const noProducts: ClubProductRow[] = []

describe("NotificationsDrawer", () => {
  beforeEach(() => {
    settings = DEFAULT_APP_SETTINGS
  })

  it("lists a conversation needing attention, linking to it", () => {
    render(
      <NotificationsDrawer products={noProducts} conversations={handOff} />
    )
    expect(
      screen
        .getByText("Conversación para atender: Ana Gómez")
        .closest("a")
        ?.getAttribute("href")
    ).toBe("/communications/conversations?id=conv-1")
    expect(
      screen.getByText("El equipo del club te va a responder por acá.")
    ).toBeTruthy()
    expect(screen.getByText("Notificaciones (1 sin leer)")).toBeTruthy()
  })

  it("links to the inbox when there are more than it lists", () => {
    render(
      <NotificationsDrawer
        products={noProducts}
        conversations={{ ...handOff, count: 7 }}
      />
    )
    expect(
      screen
        .getByText("Ver las 7 conversaciones para atender")
        .closest("a")
        ?.getAttribute("href")
    ).toBe("/communications/conversations")
  })

  it("hides them when the club turned the notification off", () => {
    settings = {
      ...DEFAULT_APP_SETTINGS,
      notifications: {
        ...DEFAULT_APP_SETTINGS.notifications,
        inApp: {
          ...DEFAULT_APP_SETTINGS.notifications.inApp,
          conversations: false,
        },
      },
    }
    render(
      <NotificationsDrawer products={noProducts} conversations={handOff} />
    )
    expect(screen.queryByText(/Conversación para atender/)).toBeNull()
    expect(screen.getByText("Sin notificaciones")).toBeTruthy()
  })

  it("says there's nothing when nothing needs attention", () => {
    render(<NotificationsDrawer products={noProducts} conversations={none} />)
    expect(screen.getByText("Sin notificaciones")).toBeTruthy()
  })
})
