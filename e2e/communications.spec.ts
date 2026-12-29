import { test, expect } from "@playwright/test"
import type { Page } from "@playwright/test"
import {
  loginAs,
  openDrawer,
  openRowMenu,
  saving,
  SIGNED_OUT_STATE,
  waitForHydration,
} from "./helpers"

// Turning communications on is organization-wide and stays on: the other
// specs only gain a consent field in the customer drawer, which they don't
// touch.
test.describe.configure({ mode: "serial" })

const unique = (prefix: string) =>
  `${prefix} ${Date.now()}-${Math.floor(Math.random() * 1e4)}`

async function enableCommunications(page: Page) {
  await page.goto("/settings/organization")
  await waitForHydration(page)
  const toggle = page.getByRole("switch", {
    name: "Usar comunicaciones por WhatsApp",
  })
  if ((await toggle.getAttribute("aria-checked")) !== "true") {
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
  }
}

test("an admin turns communications on and finds the section", async ({
  page,
}) => {
  await enableCommunications(page)
  await page.goto("/")
  await waitForHydration(page)
  // Each page is its own entry in the sidebar's Comunicaciones group.
  await page.getByRole("link", { name: "Conversaciones", exact: true }).click()
  await page.waitForURL(/\/communications\/conversations$/)
  await expect(
    page.getByRole("heading", { name: "Conversaciones", level: 1 })
  ).toBeVisible()
  await page.getByRole("link", { name: "Plantillas" }).click()
  await page.waitForURL(/\/communications\/templates$/)
  // The reservation templates exist from the start.
  await expect(
    page.getByRole("cell", { name: "Recordatorio de reserva", exact: true })
  ).toBeVisible()
  await expect(page.getByText("Borrador").first()).toBeVisible()
})

test("creates and edits a broadcast template", async ({ page }) => {
  await enableCommunications(page)
  await page.goto("/communications/templates")
  await waitForHydration(page)
  const name = unique("E2E Promo")
  const drawer = await openDrawer(page, "Nueva plantilla")
  await drawer.getByLabel("Nombre").fill(name)
  await drawer
    .getByLabel("Mensaje")
    .fill("Hola {cliente}, hay novedades en el club.")
  await expect(drawer.getByLabel("Vista previa")).toContainText(
    "Hola Lucía Gómez, hay novedades"
  )
  await drawer.getByRole("button", { name: "Crear plantilla" }).click()
  await expect(page.getByText("Plantilla creada")).toBeVisible()

  await page.getByPlaceholder("Buscar plantillas...").fill(name)
  const row = page.getByRole("row", { name: new RegExp(name) })
  await expect(row.getByText("Borrador")).toBeVisible()
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Eliminar" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Eliminar" })
    .click()
  await expect(page.getByText("Plantilla eliminada")).toBeVisible()
})

test("creates a group and adds customers to it", async ({ page }) => {
  await enableCommunications(page)
  await page.goto("/communications/groups")
  await waitForHydration(page)
  const name = unique("E2E Grupo")
  const drawer = await openDrawer(page, "Nuevo grupo")
  await drawer.getByLabel("Nombre").fill(name)
  await drawer.getByRole("button", { name: "Crear grupo" }).click()
  await expect(page.getByText("Grupo creado")).toBeVisible()

  await page.getByPlaceholder("Buscar grupos...").fill(name)
  const row = page.getByRole("row", { name: new RegExp(name) })
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Miembros" }).click()
  const members = page.getByRole("dialog")
  await expect(members.getByText("Todavía no tiene miembros.")).toBeVisible()
  const first = members.getByRole("checkbox").nth(1)
  await first.click()
  await members.getByRole("button", { name: "Agregar (1)" }).click()
  await expect(page.getByText("1 cliente agregado")).toBeVisible()
  await expect(members.getByText("En el grupo (1)")).toBeVisible()

  // The list's count names the members on hover.
  await page.keyboard.press("Escape")
  await expect(members).toBeHidden()
  await page.reload()
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar grupos...").fill(name)
  await page
    .getByRole("row", { name: new RegExp(name) })
    .getByRole("cell")
    .nth(2)
    .getByText("1", { exact: true })
    .hover()
  // Radix also renders a hidden copy for screen readers: read that one.
  await expect(page.getByRole("tooltip").getByRole("listitem")).toHaveCount(1)
})

test("saves the organization's settings and each club's FAQ", async ({
  page,
}) => {
  await enableCommunications(page)
  await page.goto("/communications/settings")
  await waitForHydration(page)
  await expect(
    page.getByText(/Costo mensual estimado de Meta: US\$/)
  ).toBeVisible()
  const general = `Se juega con lluvia (${Date.now()})`
  const north = `Pista: $20.000 (${Date.now()})`
  for (const [label, text] of [
    ["Toda la organización", general],
    ["North Branch", north],
  ]) {
    const faq = page.getByRole("textbox", { name: label })
    await saving(page, async () => {
      await faq.fill(text)
      await faq.blur()
    })
  }
  await expect(
    page.getByText("Preguntas frecuentes guardadas").first()
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole("textbox", { name: "Toda la organización" })
  ).toHaveValue(general)
  await expect(page.getByRole("textbox", { name: "North Branch" })).toHaveValue(
    north
  )
})

test("lets the assistant book by itself only when turned on", async ({
  page,
}) => {
  await enableCommunications(page)
  await page.goto("/communications/settings")
  await waitForHydration(page)
  const answers = page.getByRole("switch", { name: "Respuestas automáticas" })
  const books = page.getByRole("switch", {
    name: "Reservar sin intervención del equipo",
  })
  await expect(books).not.toBeChecked()
  await saving(page, () => books.click())
  await expect(books).toBeChecked()
  await page.reload()
  await waitForHydration(page)
  await expect(books).toBeChecked()

  // Without the assistant there's nothing to let book.
  await saving(page, () => answers.click())
  await expect(books).toBeDisabled()
  await saving(page, () => answers.click())
  await saving(page, () => books.click())
  await expect(books).not.toBeChecked()
})

test.describe("as a Manager", () => {
  test.use({ storageState: SIGNED_OUT_STATE })

  test("doesn't see or open the section", async ({ page }) => {
    await loginAs(page, "diego@padelclub.com", "padel1234")
    await expect(
      page.getByRole("link", { name: "Conversaciones" })
    ).toHaveCount(0)
    await page.goto("/communications/templates")
    await page.waitForURL(/\/settings\/ui$/)
  })
})
