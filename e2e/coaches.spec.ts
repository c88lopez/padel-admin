import { test, expect } from "@playwright/test"
import type { Locator, Page } from "@playwright/test"
import {
  dateKeyAhead,
  openDrawer,
  openRowMenu,
  pickCalendarDay,
  selectOption,
  uniquePhone,
  waitForHydration,
  workerCourt,
} from "./helpers"

// North Branch (seeded), the Default Club's sibling in the organization.
const NORTH_CLUB_ID = "00000000-0000-0000-0000-000000000002"

// Creates a coach (no birth date — it's optional) and returns its unique name.
async function createCoach(page: Page): Promise<string> {
  const name = `E2E Coach ${Date.now()}-${Math.floor(Math.random() * 1e4)}`
  const dialog = await openDrawer(page, "Nuevo entrenador")
  await dialog.getByLabel("Nombre completo").fill(name)
  await dialog.getByLabel("Teléfono").fill(uniquePhone())
  await dialog.getByRole("button", { name: "Agregar entrenador" }).click()
  await expect(page.getByText("Entrenador creado")).toBeVisible()
  return name
}

async function findRow(page: Page, name: string): Promise<Locator> {
  await page.goto("/coaches")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar entrenadores...").fill(name)
  return page.getByRole("row", { name: new RegExp(name) })
}

test("creates and deletes a coach", async ({ page }) => {
  await page.goto("/coaches")
  await waitForHydration(page)
  const name = await createCoach(page)

  const row = await findRow(page, name)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Eliminar" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Eliminar" })
    .click()
  await expect(page.getByText("Entrenador eliminado")).toBeVisible()
})

// A Coach user can be a coach's own login, created from the coach's row.
test("creates a user for a coach", async ({ page }) => {
  await page.goto("/coaches")
  await waitForHydration(page)
  const name = await createCoach(page)
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1e4)}`

  const row = await findRow(page, name)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Crear usuario" }).click()

  const dialog = page.getByRole("dialog")
  await expect(dialog.getByLabel("Nombre completo")).toHaveValue(name)
  await expect(dialog.getByRole("combobox", { name: "Rol" })).toBeDisabled()
  await dialog.getByLabel("Correo electrónico").fill(`coach${suffix}@e2e.test`)
  await dialog.getByRole("button", { name: "Default Club" }).click()
  // Built per run: a throwaway login, not a credential to keep in the repo.
  await dialog.getByLabel("Contraseña temporal").fill(`Pw1!${suffix}`)
  await dialog.getByRole("button", { name: "Agregar usuario" }).click()
  await expect(page.getByText("Usuario creado")).toBeVisible()

  // The coach is marked, and can't get a second login.
  const linked = await findRow(page, name)
  await expect(linked.getByText("Usuario", { exact: true })).toBeVisible()
  await openRowMenu(page, linked)
  await expect(
    page.getByRole("menuitem", { name: "Crear usuario" })
  ).toHaveCount(0)
  await page.keyboard.press("Escape")

  // Settings → Users shows the login with its coach.
  await page.goto("/settings/users")
  await waitForHydration(page)
  const userRow = page.getByRole("row", { name: new RegExp(`coach${suffix}`) })
  await expect(userRow.getByText(name)).toHaveCount(2)
})

test("edits a coach", async ({ page }) => {
  await page.goto("/coaches")
  await waitForHydration(page)
  const name = await createCoach(page)

  const row = await findRow(page, name)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Editar" }).click()

  const dialog = page.getByRole("dialog")
  const updated = `${name} edited`
  await dialog.getByLabel("Nombre completo").fill(updated)
  await dialog.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Entrenador actualizado")).toBeVisible()

  await findRow(page, updated)
  await expect(
    page.getByRole("cell", { name: updated, exact: true })
  ).toBeVisible()
})

test("creates a coach without a birth date", async ({ page }) => {
  await page.goto("/coaches")
  await waitForHydration(page)
  const name = await createCoach(page)

  // Birthday is optional; the table renders an em dash when it's missing.
  const row = await findRow(page, name)
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible()
  await expect(row.getByRole("cell", { name: "—" }).first()).toBeVisible()
})

// Schedules a padel class with the coach on the active club's court.
async function scheduleClass(
  page: Page,
  coach: string,
  court: string,
  dateKey: string
): Promise<void> {
  await page.goto("/coaches/classes")
  await waitForHydration(page)
  const dialog = await openDrawer(page, "Nueva clase")
  // North Branch may run pilates too (pilates.spec.ts enables it).
  if ((await dialog.getByLabel("Actividad").count()) > 0) {
    await selectOption(page, dialog, "Actividad", "Pádel")
  }
  await selectOption(page, dialog, "Entrenador", coach)
  await selectOption(page, dialog, "Pista", court)
  await pickCalendarDay(page, dialog, dateKey)
  await dialog.getByLabel("Hora de inicio").fill("21:00")
  await selectOption(page, dialog, "Duración", "1 hora")
  await dialog.getByRole("button", { name: "Programar clase" }).click()
}

test("a coach can't teach in two clubs at once", async ({ page, baseURL }) => {
  await page.goto("/coaches")
  await waitForHydration(page)
  const name = await createCoach(page)
  // Its own day, well past the other class tests', moved on a retry (which
  // reuses the database).
  const dateKey = await dateKeyAhead(page, 60 + test.info().retry, false)

  // The coach was created in the Default Club and teaches in North Branch.
  const north = [
    { name: "active_club_id", value: NORTH_CLUB_ID, url: baseURL ?? "" },
  ]
  await page.context().addCookies(north)
  await scheduleClass(page, name, "Pista 1", dateKey)
  await expect(page.getByText("Clase programada")).toBeVisible()

  await page.context().clearCookies({ name: "active_club_id" })
  await scheduleClass(page, name, workerCourt(), dateKey)
  await expect(
    page.getByText(/Este entrenador ya tiene una clase en North Branch/)
  ).toBeVisible()
})
