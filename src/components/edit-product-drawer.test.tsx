import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { EditProductDrawer } from "./edit-product-drawer"
import { updateClubProduct, updateProduct } from "@/lib/inventory.functions"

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

vi.mock("@/lib/inventory.functions", () => ({
  updateClubProduct: vi.fn(() => Promise.resolve({})),
  updateProduct: vi.fn(() => Promise.resolve({})),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const item = {
  id: "club-product-1",
  productId: "product-1",
  name: "Water Bottle",
  category: "Drinks",
  cost: 0.6,
  defaultPrice: 1.5,
  price: null,
  effectivePrice: 1.5,
  stock: 20,
  lowStockThreshold: 5,
}

describe("EditProductDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("warns that the shared fields change every club", () => {
    render(<EditProductDrawer item={item} open onOpenChange={vi.fn()} />)
    expect(
      screen.getByText(
        /Los cambios se aplican a todos los clubes de la organización/
      )
    ).toBeVisible()
  })

  it("saves only the club's fields when the shared ones are unchanged", async () => {
    const user = userEvent.setup()
    render(<EditProductDrawer item={item} open onOpenChange={vi.fn()} />)

    expect(screen.getByLabelText("Nombre del producto")).toHaveValue(
      "Water Bottle"
    )
    await user.type(screen.getByLabelText(/Precio en este club/), "1.8")
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() =>
      expect(updateClubProduct).toHaveBeenCalledWith({
        data: {
          id: "club-product-1",
          price: 1.8,
          stock: 20,
          lowStockThreshold: 5,
        },
      })
    )
    expect(updateProduct).not.toHaveBeenCalled()
  })

  it("saves the shared fields when they change", async () => {
    const user = userEvent.setup()
    render(<EditProductDrawer item={item} open onOpenChange={vi.fn()} />)

    await user.clear(screen.getByLabelText(/Precio por defecto/))
    await user.type(screen.getByLabelText(/Precio por defecto/), "2")
    await user.clear(screen.getByLabelText(/Costo/))
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))

    await waitFor(() =>
      expect(updateProduct).toHaveBeenCalledWith({
        data: {
          id: "product-1",
          name: "Water Bottle",
          category: "Drinks",
          cost: null,
          price: 2,
        },
      })
    )
    expect(updateClubProduct).toHaveBeenCalled()
  })
})
