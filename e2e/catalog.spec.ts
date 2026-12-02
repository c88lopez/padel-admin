import { test, expect } from "@playwright/test"
import type { Page } from "@playwright/test"
import {
  openDrawer,
  openRowMenu,
  selectOption,
  useNorthBranch,
  waitForHydration,
} from "./helpers"

const uniqueName = () =>
  `E2E Catalog ${Date.now()}-${Math.floor(Math.random() * 1e4)}`

async function openCatalog(page: Page, search: string) {
  await page.goto("/settings/catalog")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar productos...").fill(search)
  return page.getByRole("row", { name: new RegExp(search) })
}

async function deleteFromCatalog(page: Page, name: string) {
  await openRowMenu(page, await openCatalog(page, name))
  await page.getByRole("menuitem", { name: "Eliminar del catálogo" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Eliminar del catálogo" })
    .click()
}

test("creates, edits and deletes a product no club carries", async ({
  page,
}) => {
  await page.goto("/settings/catalog")
  await waitForHydration(page)
  const name = uniqueName()
  const dialog = await openDrawer(page, "Nuevo producto")
  await dialog.getByLabel("Nombre del producto").fill(name)
  await selectOption(page, dialog, "Categoría", "Accesorios")
  await dialog.getByLabel(/^Precio por defecto/).fill("12")
  await dialog.getByRole("button", { name: "Crear producto" }).click()
  await expect(page.getByText("Producto creado")).toBeVisible()
  await expect(dialog).toBeHidden()

  const row = await openCatalog(page, name)
  await expect(row.getByText("Ninguno")).toBeVisible()

  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Editar" }).click()
  const edit = page.getByRole("dialog")
  await edit.getByLabel("Nombre del producto").fill(`${name} edited`)
  await edit.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Producto actualizado")).toBeVisible()

  await deleteFromCatalog(page, `${name} edited`)
  await expect(page.getByText("Producto eliminado del catálogo")).toBeVisible()
  await openCatalog(page, name)
  await expect(page.getByRole("cell", { name: new RegExp(name) })).toHaveCount(
    0
  )
})

test("shows which clubs carry a product, and keeps it while one does", async ({
  page,
  baseURL,
}) => {
  // Added to North Branch's stock, which the catalog reads in that club's scope.
  await useNorthBranch(page, baseURL)
  await page.goto("/inventory")
  await waitForHydration(page)
  const name = uniqueName()
  const dialog = await openDrawer(page, "Agregar producto")
  await dialog.getByLabel("Buscar en el catálogo").fill(name)
  await dialog.getByRole("button", { name: "Crear producto nuevo" }).click()
  await selectOption(page, dialog, "Categoría", "Bebidas")
  await dialog.getByLabel(/^Precio por defecto/).fill("2")
  await dialog.getByLabel("Stock", { exact: true }).fill("5")
  await dialog.getByLabel("Umbral de stock bajo").fill("1")
  await dialog.getByRole("button", { name: "Agregar producto" }).click()
  await expect(page.getByText("Producto agregado")).toBeVisible()

  const row = await openCatalog(page, name)
  await expect(row.getByText("North Branch")).toBeVisible()
  await expect(row.getByText("Default Club")).toHaveCount(0)

  await deleteFromCatalog(page, name)
  await expect(
    page.getByText("Algún club tiene este producto en su inventario")
  ).toBeVisible()
  await expect(await openCatalog(page, name)).toBeVisible()
})
