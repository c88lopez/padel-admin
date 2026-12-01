import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { NewSaleDrawer } from "./new-sale-drawer"
import { createSale } from "@/lib/sales.functions"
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

describe("NewSaleDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the server's price and the total, and sends no price", async () => {
    const user = userEvent.setup()
    render(
      <NewSaleDrawer trigger={<button>Abrir</button>} products={products} />
    )
    await user.click(screen.getByRole("button", { name: "Abrir" }))

    await user.click(screen.getByRole("combobox"))
    expect(
      await screen.findByRole("option", { name: "Mystery (sin precio)" })
    ).toHaveAttribute("aria-disabled", "true")
    await user.click(screen.getByRole("option", { name: /Energy Drink/ }))
    await user.clear(screen.getByLabelText("Cant."))
    await user.type(screen.getByLabelText("Cant."), "3")

    expect(screen.getByTestId("line-0-price")).toHaveTextContent("$2.50")
    expect(screen.getByTestId("sale-total")).toHaveTextContent("$7.50")

    await user.click(screen.getByRole("button", { name: "Fecha" }))
    await user.click(
      screen.getAllByRole("gridcell")[10].querySelector("button")!
    )
    await user.click(screen.getByRole("button", { name: "Registrar venta" }))

    await waitFor(() => expect(createSale).toHaveBeenCalled())
    const payload = vi.mocked(createSale).mock.calls[0][0] as {
      data: { items: unknown[] }
    }
    expect(payload.data.items).toEqual([
      { clubProductId: "cp-drink", quantity: 3 },
    ])
  })
})
