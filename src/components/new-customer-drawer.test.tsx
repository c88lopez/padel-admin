import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { NewCustomerDrawer } from "./new-customer-drawer"
import {
  addCustomerToActivityList,
  createCustomer,
  updateCustomer,
} from "@/lib/customers.functions"
import { AppError } from "@/lib/errors"
import { NO_LEVELS } from "@/lib/activities/levels"
import { getTemplate } from "@/lib/activities/templates"
import type { CustomerView } from "@/hooks/use-customer-view"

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

vi.mock("@/lib/customers.functions", () => ({
  createCustomer: vi.fn(() => Promise.resolve({})),
  updateCustomer: vi.fn(() => Promise.resolve({})),
  addCustomerToActivityList: vi.fn(() => Promise.resolve({})),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

function viewFor(templateKey: "padel" | "pilates"): CustomerView {
  const template = getTemplate(templateKey)
  if (!template) throw new Error(templateKey)
  return {
    activity: {
      id: `${templateKey}-id`,
      templateKey,
      name: null,
      active: true,
    },
    levelScale: template.levels ?? NO_LEVELS,
    text: (key) => template.customers[key],
  }
}

const padel = viewFor("padel")

const existingCustomer = {
  id: "customer-1",
  fullName: "John Smith",
  email: "john@example.com",
  phone: "+54 9 11 5000 0000",
  birthDate: new Date(1985, 2, 10), // local midnight → 1985-03-10
  gender: "Male" as const,
  category: "C4",
}

describe("NewCustomerDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("validates required fields before creating", async () => {
    const user = userEvent.setup()
    render(<NewCustomerDrawer view={padel} open onOpenChange={vi.fn()} />)

    await user.click(screen.getByRole("button", { name: "Agregar jugador" }))

    expect(
      await screen.findByText("El nombre completo es obligatorio")
    ).toBeInTheDocument()
    expect(createCustomer).not.toHaveBeenCalled()
  })

  it("keeps category disabled until a gender is chosen and scopes its options", async () => {
    const user = userEvent.setup()
    render(<NewCustomerDrawer view={padel} open onOpenChange={vi.fn()} />)

    const [genderTrigger, categoryTrigger] = screen.getAllByRole("combobox")
    expect(categoryTrigger).toBeDisabled()

    await user.click(genderTrigger)
    await user.click(await screen.findByRole("option", { name: "Femenino" }))

    const enabledCategory = screen.getAllByRole("combobox")[1]
    expect(enabledCategory).toBeEnabled()

    await user.click(enabledCategory)
    // Female customers get the D-series categories, not the male C-series.
    expect(
      await screen.findByRole("option", { name: "D8" })
    ).toBeInTheDocument()
    expect(screen.queryByRole("option", { name: "C8" })).not.toBeInTheDocument()
  })

  it("creates a customer without a birth date (sends null)", async () => {
    const user = userEvent.setup()
    render(<NewCustomerDrawer view={padel} open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText("Nombre completo"), "Jane Doe")
    await user.type(
      screen.getByLabelText("Correo electrónico"),
      "jane@example.com"
    )
    await user.type(screen.getByLabelText("Teléfono"), "+54 9 11 5011 1222")

    const [genderTrigger] = screen.getAllByRole("combobox")
    await user.click(genderTrigger)
    await user.click(await screen.findByRole("option", { name: "Masculino" }))

    const categoryTrigger = screen.getAllByRole("combobox")[1]
    await user.click(categoryTrigger)
    await user.click(await screen.findByRole("option", { name: "C5" }))

    await user.click(screen.getByRole("button", { name: "Agregar jugador" }))

    await waitFor(() =>
      expect(createCustomer).toHaveBeenCalledWith({
        data: {
          fullName: "Jane Doe",
          email: "jane@example.com",
          phone: "+54 9 11 5011 1222",
          birthDate: null,
          gender: "Male",
          category: "C5",
          activityId: "padel-id",
        },
      })
    )
  })

  it("pre-fills fields when editing and saves the birth date as YYYY-MM-DD", async () => {
    const user = userEvent.setup()
    render(
      <NewCustomerDrawer
        view={padel}
        open
        customer={existingCustomer}
        onOpenChange={vi.fn()}
      />
    )

    expect(screen.getByLabelText("Nombre completo")).toHaveValue("John Smith")
    expect(
      screen.getByLabelText("Fecha de nacimiento (opcional)")
    ).toHaveTextContent("10 de marzo de 1985")

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith({
        data: {
          id: "customer-1",
          fullName: "John Smith",
          email: "john@example.com",
          phone: "+54 9 11 5000 0000",
          birthDate: "1985-03-10",
          gender: "Male",
          category: "C4",
          activityId: "padel-id",
        },
      })
    )
    expect(createCustomer).not.toHaveBeenCalled()
  })

  it("names pilates customers students and asks for no level", async () => {
    const user = userEvent.setup()
    render(
      <NewCustomerDrawer
        view={viewFor("pilates")}
        open
        onOpenChange={vi.fn()}
      />
    )

    expect(screen.getByText("Nuevo alumno")).toBeInTheDocument()
    expect(screen.queryByText("Categoría")).not.toBeInTheDocument()

    await user.type(screen.getByLabelText("Nombre completo"), "Lucía Pérez")
    await user.type(
      screen.getByLabelText("Correo electrónico"),
      "lucia@example.com"
    )
    await user.type(screen.getByLabelText("Teléfono"), "+54 9 11 5033 3444")
    await user.click(screen.getByRole("combobox"))
    await user.click(await screen.findByRole("option", { name: "Femenino" }))
    await user.click(screen.getByRole("button", { name: "Agregar alumno" }))

    await waitFor(() =>
      expect(createCustomer).toHaveBeenCalledWith({
        data: {
          fullName: "Lucía Pérez",
          email: "lucia@example.com",
          phone: "+54 9 11 5033 3444",
          birthDate: null,
          gender: "Female",
          category: null,
          activityId: "pilates-id",
        },
      })
    )
  })

  it("offers to add a customer who exists outside this activity", async () => {
    const user = userEvent.setup()
    vi.mocked(createCustomer).mockRejectedValueOnce(
      new AppError(
        "errors.customer.existsOutsideActivity",
        "Ya existe un cliente con ese nombre y teléfono, pero no está en esta actividad.",
        { customerId: "customer-9" }
      )
    )
    render(
      <NewCustomerDrawer
        view={viewFor("pilates")}
        open
        onOpenChange={vi.fn()}
      />
    )

    await user.type(screen.getByLabelText("Nombre completo"), "Marta Gil")
    await user.type(
      screen.getByLabelText("Correo electrónico"),
      "marta@example.com"
    )
    await user.type(screen.getByLabelText("Teléfono"), "+54 9 11 4000 1000")
    await user.click(screen.getByRole("combobox"))
    await user.click(await screen.findByRole("option", { name: "Femenino" }))
    await user.click(screen.getByRole("button", { name: "Agregar alumno" }))

    await user.click(
      await screen.findByRole("button", { name: "Añadir a Pilates" })
    )
    await waitFor(() =>
      expect(addCustomerToActivityList).toHaveBeenCalledWith({
        data: { id: "customer-9", activityId: "pilates-id", category: null },
      })
    )
  })

  it("refuses a phone without digits", async () => {
    const user = userEvent.setup()
    render(<NewCustomerDrawer view={padel} open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText("Teléfono"), "no tengo")
    await user.click(screen.getByRole("button", { name: "Agregar jugador" }))

    expect(
      await screen.findByText("El teléfono tiene que tener números")
    ).toBeInTheDocument()
    expect(createCustomer).not.toHaveBeenCalled()
  })

  it("says edits apply in every club", () => {
    render(
      <NewCustomerDrawer
        view={padel}
        customer={existingCustomer}
        open
        onOpenChange={vi.fn()}
      />
    )
    expect(
      screen.getByText(
        "Los cambios se aplican en todos los clubes de la organización."
      )
    ).toBeInTheDocument()
  })

  it("hides WhatsApp consent unless the organization uses communications", () => {
    render(<NewCustomerDrawer view={padel} open onOpenChange={vi.fn()} />)
    expect(
      screen.queryByText("Promociones por WhatsApp")
    ).not.toBeInTheDocument()
  })

  it("sends the phone's WhatsApp consent only when it changed", async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <NewCustomerDrawer
        view={padel}
        customer={{ ...existingCustomer, whatsappConsent: "opted_in" }}
        showWhatsappConsent
        open
        onOpenChange={vi.fn()}
      />
    )
    expect(
      screen.getByText(/Aplica a todos los clientes con este teléfono/)
    ).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith({
        data: expect.objectContaining({ whatsappConsent: undefined }),
      })
    )

    vi.mocked(updateCustomer).mockClear()
    rerender(
      <NewCustomerDrawer
        view={padel}
        customer={{ ...existingCustomer, whatsappConsent: "opted_in" }}
        showWhatsappConsent
        open
        onOpenChange={vi.fn()}
      />
    )
    const consent = screen.getByRole("combobox", {
      name: "Promociones por WhatsApp",
    })
    await user.click(consent)
    await user.click(
      await screen.findByRole("option", { name: "Dado de baja" })
    )
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith({
        data: expect.objectContaining({ whatsappConsent: "opted_out" }),
      })
    )
  })
})
