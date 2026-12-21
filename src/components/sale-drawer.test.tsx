import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { format } from "date-fns"
import { SaleDrawer } from "./sale-drawer"
import { createSale, updateSale } from "@/lib/sales.functions"
import type { ClubProductRow } from "@/lib/inventory"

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

vi.mock("@/lib/sales.functions", () => ({
  createSale: vi.fn(() => Promise.resolve({})),
  updateSale: vi.fn(() => Promise.resolve({})),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

function row(over: Partial<ClubProductRow>): ClubProductRow {
  return {
    id: "cp",
    productId: "p",
    name: "Item",
    category: "Drinks",
    cost: null,
    defaultPrice: null,
    price: null,
    effectivePrice: null,
    stock: 10,
    lowStockThreshold: 1,
    ...over,
  }
}

const products = [
  row({
    id: "cp-drink",
    name: "Energy Drink",
    price: 2.5,
    effectivePrice: 2.5,
  }),
  row({ id: "cp-mystery", name: "Mystery" }),
]

describe("SaleDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the server's price and the total, and sends today by default and no price", async () => {
    const user = userEvent.setup()
    render(<SaleDrawer trigger={<button>Abrir</button>} products={products} />)
    await user.click(screen.getByRole("button", { name: "Abrir" }))

    await user.click(screen.getByRole("combobox"))
    expect(
      await screen.findByRole("option", { name: "Mystery (sin precio)" })
    ).toHaveAttribute("aria-disabled", "true")
    await user.click(screen.getByRole("option", { name: /Energy Drink/ }))
    await user.clear(screen.getByLabelText("Cant."))
    await user.type(screen.getByLabelText("Cant."), "3")

    expect(screen.getByTestId("line-0-price")).toHaveTextContent("$2,50")
    expect(screen.getByTestId("sale-total")).toHaveTextContent("$7,50")

    await user.click(screen.getByRole("button", { name: "Registrar venta" }))

    await waitFor(() => expect(createSale).toHaveBeenCalled())
    const payload = vi.mocked(createSale).mock.calls[0][0] as {
      data: { date: string; items: unknown[] }
    }
    expect(payload.data.date).toBe(format(new Date(), "yyyy-MM-dd"))
    expect(payload.data.items).toEqual([
      { clubProductId: "cp-drink", quantity: 3 },
    ])
  })

  it("edits a sale: its products keep their price and its quantities count as stock", async () => {
    const user = userEvent.setup()
    render(
      <SaleDrawer
        open
        onOpenChange={() => {}}
        products={products}
        sale={{
          id: "sale-1",
          date: "2026-03-02",
          soldBy: "Ana",
          editableUntil: "2026-03-03T10:00:00.000Z",
          items: [
            {
              item: "Energy Drink",
              quantity: 2,
              unitPrice: 2,
              clubProductId: "cp-drink",
            },
          ],
        }}
      />
    )

    expect(screen.getByText("Editar venta")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Fecha" })).toHaveTextContent(
      "2 de marzo de 2026"
    )
    // The price it was sold at, not today's $2,50.
    expect(screen.getByTestId("line-0-price")).toHaveTextContent("$2,00")
    expect(screen.getByRole("combobox")).toHaveTextContent(
      "Energy Drink (12 en stock)"
    )

    await user.clear(screen.getByLabelText("Cant."))
    await user.type(screen.getByLabelText("Cant."), "1")
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() => expect(updateSale).toHaveBeenCalled())
    expect(vi.mocked(updateSale).mock.calls[0][0]).toEqual({
      data: {
        id: "sale-1",
        date: "2026-03-02",
        items: [{ clubProductId: "cp-drink", quantity: 1 }],
      },
    })
    expect(createSale).not.toHaveBeenCalled()
  })
})
