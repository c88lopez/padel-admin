import { test, expect } from "@playwright/test"
import type { Locator, Page } from "@playwright/test"
import {
  openDrawer,
  selectOption,
  waitForHydration,
  openRowMenu,
} from "./helpers"

// An amount as the app shows it: "$1.234,50".
const money = (amount: number) =>
  `$${amount.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Adds a new catalog product to the club through the drawer and returns its
// unique name. `price` is the product's default price; `clubPrice` the club's
// own. `stock` and `threshold` let callers create low-stock items.
async function createItem(
  page: Page,
  {
    price = 9.5,
    clubPrice,
    stock = 25,
    threshold = 5,
  }: {
    price?: number
    clubPrice?: number
    stock?: number
    threshold?: number
  } = {}
): Promise<string> {
  const name = `E2E Item ${Date.now()}-${Math.floor(Math.random() * 1e4)}`
  const dialog = await openDrawer(page, "Agregar producto")
  await dialog.getByLabel("Buscar en el catálogo").fill(name)
  await dialog.getByRole("button", { name: "Crear producto nuevo" }).click()
  await expect(dialog.getByLabel("Nombre del producto")).toHaveValue(name)
  await selectOption(page, dialog, "Categoría", "Bebidas")
  // The price labels include the currency symbol, e.g. "Precio por defecto ($)".
  await dialog.getByLabel(/^Precio por defecto/).fill(String(price))
  if (clubPrice !== undefined)
    await dialog.getByLabel(/^Precio en este club/).fill(String(clubPrice))
  await dialog.getByLabel("Stock", { exact: true }).fill(String(stock))
  await dialog.getByLabel("Umbral de stock bajo").fill(String(threshold))
  await dialog.getByRole("button", { name: "Agregar producto" }).click()
  // Toasts can briefly overlap when creating several items in a row.
  await expect(page.getByText("Producto agregado").first()).toBeVisible()
  // Wait for the drawer to finish closing so a follow-up create can't click the
  // still-animating one.
  await expect(dialog).toBeHidden()
  return name
}

// Records a sale of one product, on the default date (today).
async function sell(page: Page, name: string, quantity: number) {
  await page.goto("/inventory/sales-log")
  await waitForHydration(page)
  const dialog = await openDrawer(page, "Nueva venta")
  // The product option text is "{name} ({stock} en stock)": match by name.
  await dialog.getByLabel("Producto").click()
  await page.getByRole("option", { name: new RegExp(name) }).click()
  await dialog.getByLabel("Cant.").fill(String(quantity))
  await dialog.getByRole("button", { name: "Registrar venta" }).click()
  await expect(page.getByText("Venta registrada")).toBeVisible()
}

// Opens /inventory fresh and filters to a unique product (the table paginates at
// 10 rows). A fresh load avoids a lingering modal drawer hiding the table.
async function findRow(page: Page, name: string): Promise<Locator> {
  await page.goto("/inventory")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar productos...").fill(name)
  return page.getByRole("row", { name: new RegExp(name) })
}

test("adds a new product to the club", async ({ page }) => {
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = await createItem(page)

  await findRow(page, name)
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible()
})

test("edits a product", async ({ page }) => {
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = await createItem(page)

  const row = await findRow(page, name)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Editar" }).click()

  const dialog = page.getByRole("dialog")
  const updated = `${name} edited`
  await dialog.getByLabel("Nombre del producto").fill(updated)
  await dialog.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Producto actualizado")).toBeVisible()

  await findRow(page, updated)
  await expect(
    page.getByRole("cell", { name: updated, exact: true })
  ).toBeVisible()
})

test("removes a product from the club, keeping it in the catalog", async ({
  page,
}) => {
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = await createItem(page)

  const row = await findRow(page, name)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Quitar del club" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Quitar del club" })
    .click()
  await expect(page.getByText("Producto quitado del club")).toBeVisible()

  await findRow(page, name)
  await expect(page.getByRole("cell", { name, exact: true })).toHaveCount(0)

  // The catalog still has it, so it can be added back.
  const dialog = await openDrawer(page, "Agregar producto")
  await dialog.getByLabel("Buscar en el catálogo").fill(name)
  await dialog.getByRole("button", { name: new RegExp(name) }).click()
  await dialog.getByLabel("Umbral de stock bajo").fill("1")
  await dialog.getByRole("button", { name: "Agregar producto" }).click()
  await expect(page.getByText("Producto agregado")).toBeVisible()
  await findRow(page, name)
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible()
})

test("sells at the club's price, and a later price change keeps the sale", async ({
  page,
}) => {
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = await createItem(page, { price: 4, clubPrice: 6 })

  let row = await findRow(page, name)
  await expect(row).toContainText("$6,00")
  await expect(row).not.toContainText("por defecto")

  await sell(page, name, 1)
  await page.goto("/inventory/sales-log")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar ventas...").fill(name)
  const sale = page.getByRole("row", { name: /1 artículo/ })
  await expect(sale).toContainText("$6,00")

  // Back to the default price.
  row = await findRow(page, name)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Editar" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel(/^Precio en este club/).fill("")
  await dialog.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Producto actualizado")).toBeVisible()
  row = await findRow(page, name)
  await expect(row).toContainText("$4,00")
  await expect(row).toContainText("por defecto")

  await page.goto("/inventory/sales-log")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar ventas...").fill(name)
  await expect(page.getByRole("row", { name: /1 artículo/ })).toContainText(
    "$6,00"
  )
})

test("flags an item below its low-stock threshold", async ({ page }) => {
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = await createItem(page, { stock: 2, threshold: 5 })

  // Reload so the header layout's stock list (which feeds the bell) includes the
  // new low-stock item, then open the notifications drawer.
  await page.goto("/inventory")
  await waitForHydration(page)
  await page.getByRole("button", { name: /Notificaciones/ }).click()
  await expect(page.getByText(`Stock bajo: ${name}`)).toBeVisible()
})

test("records a sale in the sales log", async ({ page }) => {
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = await createItem(page, { stock: 25, threshold: 5 })
  await sell(page, name, 2)

  // Stock should have decremented from 25 to 23.
  const row = await findRow(page, name)
  await expect(row.getByText(/^23 unidades$/)).toBeVisible()
})

test("edits a recent sale, moving the stock by the difference", async ({
  page,
}) => {
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = await createItem(page, { price: 9.5, stock: 25 })
  await sell(page, name, 2)

  await page.goto("/inventory/sales-log")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar ventas...").fill(name)
  const sale = page.getByRole("row", { name: /1 artículo/ })
  // The seeded Owner e2e signs in as.
  await expect(sale).toContainText("Club Admin")
  await sale.getByRole("button", { name: "Editar venta" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Editar venta")).toBeVisible()
  await dialog.getByLabel("Cant.").fill("5")
  await dialog.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Venta actualizada")).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(sale).toContainText("$47,50")

  // 25 - 2, then 3 more for the edit.
  await page.goto("/inventory")
  await waitForHydration(page)
  const row = await findRow(page, name)
  await expect(row.getByText(/^20 unidades$/)).toBeVisible()
})

test("records a multi-item sale and shows correct data when expanded", async ({
  page,
}) => {
  // Create six distinct products with known prices so subtotals are verifiable.
  // price = 1..6, qty = 2..7 → no subtotal equals its own unit price.
  await page.goto("/inventory")
  await waitForHydration(page)
  const lines: { name: string; price: number; qty: number }[] = []
  for (let i = 0; i < 6; i++) {
    const price = i + 1
    const name = await createItem(page, { price, stock: 50 })
    lines.push({ name, price, qty: i + 2 })
  }

  // Record a single sale containing all six line items.
  await page.goto("/inventory/sales-log")
  await waitForHydration(page)
  const dialog = await openDrawer(page, "Nueva venta")
  // The drawer starts with one line; add the other five.
  for (let i = 1; i < lines.length; i++) {
    await dialog.getByRole("button", { name: "Agregar artículo" }).click()
  }
  for (let i = 0; i < lines.length; i++) {
    const block = dialog.locator("div.rounded-md.border.p-3").nth(i)
    await block.getByLabel("Producto").click()
    const option = page.getByRole("option", {
      name: `${lines[i].name} (50 en stock)`,
      exact: true,
    })
    await option.click()
    await option.waitFor({ state: "hidden" })
    await block.getByLabel("Cant.").fill(String(lines[i].qty))
  }
  await dialog.getByRole("button", { name: "Registrar venta" }).click()
  await expect(page.getByText("Venta registrada")).toBeVisible()

  // The collapsed row should summarise the sale: "6 items" and the grand total.
  await page.goto("/inventory/sales-log")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar ventas...").fill(lines[0].name)
  const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0)
  const summaryRow = page.getByRole("row", { name: /6 artículos/ })
  await expect(summaryRow).toBeVisible()
  await expect(summaryRow).toContainText(money(total))

  // Expand and verify every line's product, quantity, unit price and subtotal.
  // Matching the full row name (exact) asserts all four cells at once and avoids
  // also matching the wrapper row, whose name concatenates the whole sub-table.
  await summaryRow.click()
  for (const line of lines) {
    const unitPrice = money(line.price)
    const subtotal = money(line.price * line.qty)
    const expected = `${line.name} ${line.qty} ${unitPrice} ${subtotal}`
    await expect(
      page.getByRole("row", { name: expected, exact: true })
    ).toBeVisible()
  }
})
