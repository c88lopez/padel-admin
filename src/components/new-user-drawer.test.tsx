import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { NewUserDrawer } from "./new-user-drawer"
import type { UserFormData } from "./new-user-drawer"
import type * as AppSettingsModule from "@/lib/app-settings"

// `vaul` reads computed transforms on pointer events and crashes under jsdom;
// swap the drawer shell for passthroughs so we test the form inside it.
vi.mock("@/components/ui/drawer", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Drawer: Pass,
    DrawerTrigger: Pass,
    DrawerContent: Pass,
    DrawerHeader: Pass,
    DrawerTitle: Pass,
    DrawerFooter: Pass,
    DrawerClose: Pass,
  }
})

// The password policy comes from the authenticated layout's loader.
vi.mock("@/lib/app-settings", async (importOriginal) => {
  const actual = await importOriginal<typeof AppSettingsModule>()
  return { ...actual, useAppSettings: () => actual.DEFAULT_APP_SETTINGS }
})

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const CLUBS = [
  { id: "club-a", name: "Club A" },
  { id: "club-b", name: "Club B" },
]

function renderDrawer(user: UserFormData) {
  const onSave = vi.fn<(data: UserFormData) => Promise<void>>(() =>
    Promise.resolve()
  )
  render(
    <NewUserDrawer
      open
      onOpenChange={() => {}}
      user={user}
      canAssignClubs
      clubs={CLUBS}
      onSave={onSave}
    />
  )
  return onSave
}

const base = { name: "Ana", email: "ana@club.test" }

beforeEach(() => {
  vi.clearAllMocks()
})

describe("NewUserDrawer clubs", () => {
  it("assigns no clubs to Owner and Admin, who reach all of them", async () => {
    const onSave = renderDrawer({ ...base, role: "Admin", clubIds: ["club-a"] })
    expect(screen.getByText("Acceso a todos los clubes")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Club A" })).toBeNull()

    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0].clubIds).toEqual([])
  })

  it("lets the other roles pick their clubs", async () => {
    const onSave = renderDrawer({
      ...base,
      role: "Manager",
      clubIds: ["club-a"],
    })
    expect(screen.queryByText("Acceso a todos los clubes")).toBeNull()

    await userEvent.click(screen.getByRole("button", { name: "Club B" }))
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0].clubIds).toEqual(["club-a", "club-b"])
  })

  it("needs a club for the roles below Admin", async () => {
    const onSave = renderDrawer({ ...base, role: "Coach", clubIds: [] })
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    expect(await screen.findByText("Selecciona un club")).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
  })
})
