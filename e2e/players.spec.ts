import { test, expect } from "@playwright/test"
import {
  openDrawer,
  openRowMenu,
  selectOption,
  SIGNED_OUT_STATE,
  uniquePhone,
  waitForHydration,
} from "./helpers"

// A Player is a customer's own login: an admin creates it from the customer's
// row, and the admin app is closed to it.
test("creates a Player from a customer, who can't open the admin app", async ({
  page,
  browser,
}) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e4)}`
  const name = `E2E Player ${suffix}`
  const email = `player${suffix.replace(/-/g, "")}@e2e.test`
  // Built per run: a throwaway login, not a credential to keep in the repo.
  const password = `Pw1!${suffix}`

  await page.goto("/customers")
  await waitForHydration(page)
  const customerDialog = await openDrawer(page, "Nuevo jugador")
  await customerDialog.getByLabel("Nombre completo").fill(name)
  await customerDialog.getByLabel("Correo electrónico").fill(email)
  await customerDialog.getByLabel("Teléfono").fill(uniquePhone())
  await selectOption(page, customerDialog, "Género", "Masculino")
  await selectOption(page, customerDialog, "Categoría", "C4")
  await customerDialog.getByRole("button", { name: "Agregar jugador" }).click()
  await expect(page.getByText("Jugador creado")).toBeVisible()

  await page.goto("/customers")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar jugadores...").fill(name)
  const row = page.getByRole("row", { name: new RegExp(name) })
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Crear usuario" }).click()

  const userDialog = page.getByRole("dialog")
  await expect(userDialog.getByLabel("Nombre completo")).toHaveValue(name)
  await expect(userDialog.getByLabel("Correo electrónico")).toHaveValue(email)
  await userDialog.getByLabel("Contraseña temporal").fill(password)
  await userDialog.getByRole("button", { name: "Agregar usuario" }).click()
  await expect(page.getByText("Usuario creado")).toBeVisible()

  // The customer is marked, and can't get a second login.
  await page.goto("/customers")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar jugadores...").fill(name)
  await expect(row.getByText("Usuario", { exact: true })).toBeVisible()
  await openRowMenu(page, row)
  await expect(
    page.getByRole("menuitem", { name: "Crear usuario" })
  ).toHaveCount(0)
  await page.keyboard.press("Escape")

  // Signed in, the Player lands on their own pages, even from a deep link
  // into the admin app.
  const context = await browser.newContext({ storageState: SIGNED_OUT_STATE })
  const playerPage = await context.newPage()
  try {
    await playerPage.goto("/login")
    await expect(async () => {
      if (new URL(playerPage.url()).pathname !== "/login") return
      await waitForHydration(playerPage)
      await playerPage.getByLabel("Correo electrónico").fill(email)
      await playerPage.getByLabel("Contraseña", { exact: true }).fill(password)
      await playerPage.getByRole("button", { name: "Iniciar sesión" }).click()
      await playerPage.waitForURL(/\/player$/, { timeout: 8000 })
    }).toPass({ timeout: 60_000 })
    await expect(
      playerPage.getByRole("heading", { name: "Mi agenda" })
    ).toBeVisible()
    await expect(
      playerPage.getByText("No tienes clases ni reservas próximas.")
    ).toBeVisible()

    await playerPage.goto("/customers")
    await playerPage.waitForURL(/\/player$/)

    // Their profile: contact details, then the password.
    await playerPage.getByRole("link", { name: "Mi perfil" }).click()
    await playerPage.waitForURL(/\/player\/profile$/)
    await waitForHydration(playerPage)
    const phone = uniquePhone()
    await playerPage.getByLabel("Teléfono").fill(phone)
    await playerPage.getByRole("button", { name: "Guardar cambios" }).click()
    await expect(playerPage.getByText("Perfil actualizado")).toBeVisible()
    await playerPage.reload()
    await expect(playerPage.getByLabel("Teléfono")).toHaveValue(phone)

    await playerPage.getByLabel("Contraseña actual").fill("wrong-password")
    await playerPage
      .getByLabel("Contraseña nueva", { exact: true })
      .fill("N3wSecret!x")
    await playerPage
      .getByLabel("Repite la contraseña nueva")
      .fill("N3wSecret!x")
    await playerPage.getByRole("button", { name: "Cambiar contraseña" }).click()
    await expect(
      playerPage.getByText("La contraseña actual no es correcta.")
    ).toBeVisible()
    await playerPage.getByLabel("Contraseña actual").fill(password)
    await playerPage.getByRole("button", { name: "Cambiar contraseña" }).click()
    await expect(playerPage.getByText("Contraseña cambiada")).toBeVisible()
  } finally {
    await context.close()
  }
})
