import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AddProductDrawer } from "./add-product-drawer"
import { addClubProduct, searchProducts } from "@/lib/inventory.functions"

// `vaul` (the drawer animation lib) attaches pointer handlers that crash under
// jsdom. We're testing the form inside the drawer, so pass the shell through.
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
  addClubProduct: vi.fn(() => Promise.resolve({})),
  searchProducts: vi.fn(() => Promise.resolve([])),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const grip = {
  id: "product-grip",
  name: "Grip",
  category: "Accessories",
  price: 4.5,
}

describe("AddProductDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("adds a catalog product with the club's own price", async () => {
    vi.mocked(searchProducts).mockResolvedValue([grip] as never)
    const user = userEvent.setup()
    render(<AddProductDrawer open onOpenChange={vi.fn()} />)

    await user.click(await screen.findByRole("button", { name: /Grip/ }))
    expect(screen.getByLabelText(/Precio en este club/)).toHaveAttribute(
      "placeholder",
      expect.stringContaining("Por defecto")
    )
    await user.type(screen.getByLabelText(/Precio en este club/), "5")
    await user.clear(screen.getByLabelText("Stock"))
    await user.type(screen.getByLabelText("Stock"), "12")
    await user.type(screen.getByLabelText("Umbral de stock bajo"), "4")
    await user.click(screen.getByRole("button", { name: "Agregar producto" }))

    await waitFor(() =>
      expect(addClubProduct).toHaveBeenCalledWith({
        data: {
          productId: "product-grip",
          price: 5,
          stock: 12,
          lowStockThreshold: 4,
        },
      })
    )
  })

  it("leaves the club's price empty to use the default", async () => {
    vi.mocked(searchProducts).mockResolvedValue([grip] as never)
    const user = userEvent.setup()
    render(<AddProductDrawer open onOpenChange={vi.fn()} />)

    await user.click(await screen.findByRole("button", { name: /Grip/ }))
    await user.type(screen.getByLabelText("Umbral de stock bajo"), "1")
    await user.click(screen.getByRole("button", { name: "Agregar producto" }))

    await waitFor(() =>
      expect(addClubProduct).toHaveBeenCalledWith({
        data: {
          productId: "product-grip",
          price: null,
          stock: 0,
          lowStockThreshold: 1,
        },
      })
    )
  })

  it("creates a new catalog product, named after the search", async () => {
    const user = userEvent.setup()
    render(<AddProductDrawer open onOpenChange={vi.fn()} />)

    await user.type(screen.getByLabelText("Buscar en el catálogo"), "Towel")
    await user.click(
      screen.getByRole("button", { name: "Crear producto nuevo" })
    )
    expect(screen.getByLabelText("Nombre del producto")).toHaveValue("Towel")
    await user.click(screen.getByRole("combobox"))
    await user.click(await screen.findByRole("option", { name: "Accesorios" }))
    await user.type(screen.getByLabelText(/Costo/), "4")
    await user.type(screen.getByLabelText(/Precio por defecto/), "9")
    await user.type(screen.getByLabelText("Umbral de stock bajo"), "2")
    await user.click(screen.getByRole("button", { name: "Agregar producto" }))

    await waitFor(() =>
      expect(addClubProduct).toHaveBeenCalledWith({
        data: {
          product: {
            name: "Towel",
            category: "Accessories",
            cost: 4,
            price: 9,
          },
          price: null,
          stock: 0,
          lowStockThreshold: 2,
        },
      })
    )
  })

  it("requires a name, a category and a threshold for a new product", async () => {
    const user = userEvent.setup()
    render(<AddProductDrawer open onOpenChange={vi.fn()} />)

    await user.click(
      screen.getByRole("button", { name: "Crear producto nuevo" })
    )
    await user.click(screen.getByRole("button", { name: "Agregar producto" }))

    expect(
      await screen.findByText("El nombre es obligatorio")
    ).toBeInTheDocument()
    expect(screen.getByText("La categoría es obligatoria")).toBeInTheDocument()
    expect(
      screen.getByText("El umbral de stock bajo es obligatorio")
    ).toBeInTheDocument()
    expect(addClubProduct).not.toHaveBeenCalled()
  })
})
