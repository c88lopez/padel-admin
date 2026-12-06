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

const CUSTOMERS = [
  { id: "cust-1", name: "Bruno Díaz", email: "bruno@mail.test" },
  {
    id: "cust-2",
    name: "Cata Ruiz",
    email: "cata@mail.test",
    userId: "u-9",
  },
]

describe("NewUserDrawer Player", () => {
  it("links a Player to a customer, without clubs", async () => {
    const onSave = renderDrawer({ ...base, role: "Player", clubIds: [] })
    expect(screen.queryByRole("button", { name: "Club A" })).toBeNull()

    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    expect(
      await screen.findByText("Selecciona el cliente", { selector: "p" })
    ).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
  })

  it("offers customers without a login and fills in their details", async () => {
    const onSave = vi.fn<(data: UserFormData) => Promise<void>>(() =>
      Promise.resolve()
    )
    render(
      <NewUserDrawer
        open
        onOpenChange={() => {}}
        user={{ name: "", email: "", role: "Player", clubIds: [] }}
        canAssignClubs
        clubs={CLUBS}
        customers={CUSTOMERS}
        onSave={onSave}
      />
    )
    await userEvent.click(screen.getByRole("combobox", { name: "Cliente" }))
    expect(screen.queryByRole("option", { name: "Cata Ruiz" })).toBeNull()
    await userEvent.click(
      await screen.findByRole("option", { name: "Bruno Díaz" })
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({
      name: "Bruno Díaz",
      email: "bruno@mail.test",
      role: "Player",
      clubIds: [],
      customerId: "cust-1",
    })
  })

  it("creates a customer's login with the Player role fixed", async () => {
    const onSave = vi.fn<(data: UserFormData) => Promise<void>>(() =>
      Promise.resolve()
    )
    render(
      <NewUserDrawer
        open
        onOpenChange={() => {}}
        forCustomer={CUSTOMERS[0]}
        onSave={onSave}
      />
    )
    expect(screen.getByDisplayValue("Bruno Díaz")).toBeTruthy()
    expect(screen.getByDisplayValue("bruno@mail.test")).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Rol" })).toBeDisabled()
    expect(screen.queryByRole("combobox", { name: "Cliente" })).toBeNull()

    await userEvent.type(
      screen.getByPlaceholderText("Define una contraseña inicial"),
      "Secreto123!"
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Agregar usuario" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({
      role: "Player",
      customerId: "cust-1",
    })
  })

  it("doesn't link staff roles to a customer", async () => {
    const onSave = renderDrawer({
      ...base,
      role: "Manager",
      clubIds: ["club-a"],
      customerId: "cust-1",
    })
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0].customerId).toBeNull()
  })
})

const COACHES = [
  { id: "coach-1", name: "Diego Paz", email: "" },
  { id: "coach-2", name: "Eva Gil", email: "", userId: "u-8" },
]

describe("NewUserDrawer Coach", () => {
  it("saves a Coach without a coach, which is optional", async () => {
    const onSave = renderDrawer({ ...base, role: "Coach", clubIds: ["club-a"] })
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0].coachId).toBeNull()
  })

  it("offers coaches without a login", async () => {
    const onSave = vi.fn<(data: UserFormData) => Promise<void>>(() =>
      Promise.resolve()
    )
    render(
      <NewUserDrawer
        open
        onOpenChange={() => {}}
        user={{ ...base, role: "Coach", clubIds: ["club-a"] }}
        canAssignClubs
        clubs={CLUBS}
        coaches={COACHES}
        onSave={onSave}
      />
    )
    await userEvent.click(screen.getByRole("combobox", { name: "Entrenador" }))
    expect(screen.queryByRole("option", { name: "Eva Gil" })).toBeNull()
    await userEvent.click(
      await screen.findByRole("option", { name: "Diego Paz" })
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({
      name: "Ana",
      role: "Coach",
      coachId: "coach-1",
    })
  })

  it("creates a coach's login with the Coach role fixed and their clubs", async () => {
    const onSave = vi.fn<(data: UserFormData) => Promise<void>>(() =>
      Promise.resolve()
    )
    render(
      <NewUserDrawer
        open
        onOpenChange={() => {}}
        forCoach={COACHES[0]}
        canAssignClubs
        clubs={CLUBS}
        onSave={onSave}
      />
    )
    expect(screen.getByDisplayValue("Diego Paz")).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Rol" })).toBeDisabled()
    expect(screen.queryByRole("combobox", { name: "Entrenador" })).toBeNull()

    await userEvent.type(
      screen.getByPlaceholderText("usuario@email.com"),
      "diego@club.test"
    )
    await userEvent.click(screen.getByRole("button", { name: "Club B" }))
    await userEvent.type(
      screen.getByPlaceholderText("Define una contraseña inicial"),
      "Secreto123!"
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Agregar usuario" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({
      email: "diego@club.test",
      role: "Coach",
      clubIds: ["club-b"],
      coachId: "coach-1",
    })
  })

  it("links an Admin who also coaches", async () => {
    const onSave = vi.fn<(data: UserFormData) => Promise<void>>(() =>
      Promise.resolve()
    )
    render(
      <NewUserDrawer
        open
        onOpenChange={() => {}}
        user={{ ...base, role: "Admin", clubIds: [] }}
        canAssignClubs
        clubs={CLUBS}
        coaches={COACHES}
        onSave={onSave}
      />
    )
    await userEvent.click(screen.getByRole("combobox", { name: "Entrenador" }))
    await userEvent.click(
      await screen.findByRole("option", { name: "Diego Paz" })
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({
      role: "Admin",
      coachId: "coach-1",
    })
  })

  it("doesn't link other roles to a coach", async () => {
    const onSave = renderDrawer({
      ...base,
      role: "Manager",
      clubIds: ["club-a"],
      coachId: "coach-1",
    })
    await userEvent.click(
      screen.getByRole("button", { name: "Guardar cambios" })
    )
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0].coachId).toBeNull()
  })
})
