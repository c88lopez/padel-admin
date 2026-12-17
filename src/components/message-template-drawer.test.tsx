import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MessageTemplateDrawer } from "./message-template-drawer"
import {
  createMessageTemplate,
  updateMessageTemplate,
} from "@/lib/message-templates.functions"
import type { MessageTemplateRecord } from "@/lib/message-templates.functions"

// `vaul` crashes under jsdom; test the form inside the drawer.
vi.mock("@/components/ui/drawer", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Drawer: Pass,
    DrawerContent: Pass,
    DrawerHeader: Pass,
    DrawerTitle: Pass,
    DrawerDescription: Pass,
    DrawerFooter: Pass,
    DrawerClose: Pass,
  }
})

vi.mock("@/lib/message-templates.functions", () => ({
  createMessageTemplate: vi.fn(() => Promise.resolve({})),
  updateMessageTemplate: vi.fn(() => Promise.resolve({})),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const reminder: MessageTemplateRecord = {
  id: "t-1",
  name: "Recordatorio de reserva",
  purpose: "reservation_reminder",
  category: "utility",
  body: "Hola {cliente}, te esperamos el {fecha} en {club}.",
  status: "rejected",
  rejectionReason: "Formato incorrecto",
  submittedAt: new Date("2026-12-01T10:00:00Z"),
  updatedAt: new Date(),
  system: true,
}

describe("MessageTemplateDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("previews with example values and inserts variables at the cursor", async () => {
    const user = userEvent.setup()
    render(<MessageTemplateDrawer open onOpenChange={vi.fn()} />)

    const body = screen.getByLabelText("Mensaje")
    await user.type(body, "Hola , te esperamos")
    ;(body as HTMLTextAreaElement).setSelectionRange(5, 5)
    await user.click(screen.getByRole("button", { name: "{cliente}" }))

    expect(body).toHaveValue("Hola {cliente}, te esperamos")
    expect(screen.getByLabelText("Vista previa")).toHaveTextContent(
      "Hola Lucía Gómez, te esperamos"
    )
    // Broadcasts can't use booking variables.
    expect(screen.queryByRole("button", { name: "{fecha}" })).toBeNull()
  })

  it("shows problems and doesn't save an invalid body", async () => {
    const user = userEvent.setup()
    render(<MessageTemplateDrawer open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText("Nombre"), "Promo")
    await user.type(screen.getByLabelText("Mensaje"), "Hola a todos {{otro}}")

    expect(screen.getByRole("alert")).toHaveTextContent(
      "La variable {otro} no existe."
    )
    await user.click(screen.getByRole("button", { name: "Crear plantilla" }))
    expect(createMessageTemplate).not.toHaveBeenCalled()
  })

  it("creates a broadcast", async () => {
    const user = userEvent.setup()
    render(<MessageTemplateDrawer open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText("Nombre"), "Promo")
    await user.type(
      screen.getByLabelText("Mensaje"),
      "Hola, hay novedades en {{club} esta semana."
    )
    await user.click(screen.getByRole("button", { name: "Crear plantilla" }))

    await waitFor(() =>
      expect(createMessageTemplate).toHaveBeenCalledWith({
        data: {
          name: "Promo",
          category: "marketing",
          body: "Hola, hay novedades en {club} esta semana.",
        },
      })
    )
  })

  it("edits a system template: booking variables, its buttons, no category", async () => {
    const user = userEvent.setup()
    render(
      <MessageTemplateDrawer template={reminder} open onOpenChange={vi.fn()} />
    )

    expect(screen.getByRole("button", { name: "{fecha}" })).toBeInTheDocument()
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(screen.getByText("Confirmar")).toBeInTheDocument()
    expect(
      screen.getByText("Cancelar", { selector: "span" })
    ).toBeInTheDocument()
    expect(screen.getByText(/Al guardar vuelve a borrador/)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() =>
      expect(updateMessageTemplate).toHaveBeenCalledWith({
        data: {
          id: "t-1",
          name: "Recordatorio de reserva",
          category: "utility",
          body: reminder.body,
        },
      })
    )
  })
})
