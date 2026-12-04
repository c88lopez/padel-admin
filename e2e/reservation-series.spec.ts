import { test, expect } from "@playwright/test"
import type { Locator, Page } from "@playwright/test"
import {
  dateKeyAhead,
  openDrawer,
  openRowMenu,
  pickCalendarDay,
  selectOption,
  waitForHydration,
  workerCourt,
} from "./helpers"

// Picks a row menu item and waits for what it opens. Retried: the list
// re-renders after each change, which can close the menu under the click.
async function openFromRow(
  page: Page,
  row: Locator,
  item: string,
  opened: Locator
): Promise<void> {
  await expect(async () => {
    if (await opened.isVisible()) return
    await page.keyboard.press("Escape")
    await openRowMenu(page, row)
    await page.getByRole("menuitem", { name: item }).click({ timeout: 2000 })
    await expect(opened).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })
}

test("repeats a booking, shows it once, deletes with scopes", async ({
  page,
}) => {
  test.setTimeout(90_000)
  const customer = `E2E Turno ${Date.now()}`
  // 22:00 on this worker's court, which no other test books. Two weekly
  // dates span a week, so a retry (which reuses the database) starts 8 days
  // on, clear of the last attempt and inside the 30-day advance window.
  const dateKey = await dateKeyAhead(page, 2 + 8 * test.info().retry)

  await page.goto("/reservations")
  await waitForHydration(page)
  const drawer = await openDrawer(page, "Nueva reserva")
  await drawer.getByLabel("Jugador").fill(customer)
  await selectOption(page, drawer, "Pista", workerCourt())
  await pickCalendarDay(page, drawer, dateKey)
  await drawer.getByLabel("Hora de inicio").fill("22:00")
  await selectOption(page, drawer, "Duración", "1 hora")

  await drawer.getByLabel("Repetir", { exact: true }).click()
  await page.getByRole("option", { name: "Personalizar…" }).click()
  const custom = page.getByRole("dialog", { name: "Repetición personalizada" })
  await custom.getByRole("radio", { name: "Después de" }).click()
  await custom.getByRole("spinbutton", { name: "Después de" }).fill("2")
  await custom.getByRole("button", { name: "Listo" }).click()
  await expect(custom).toBeHidden()
  await expect(drawer.getByText("Se crearán 2 reservas")).toBeVisible()
  // Every date starts unpaid.
  await expect(drawer.getByText("Cada fecha empieza sin pagar.")).toBeVisible()
  await drawer.getByRole("button", { name: "Crear reserva" }).click()
  await expect(page.getByText("Reserva recurrente creada")).toBeVisible()
  await expect(drawer).toBeHidden()

  // The list shows the series once, with its bookings nested under it.
  await page.getByPlaceholder("Buscar reservas...").fill(customer)
  const rows = page.getByRole("row", { name: new RegExp(customer) })
  await expect(rows).toHaveCount(1)
  const seriesRow = rows.first()
  await expect(seriesRow).toContainText("2 restantes")
  await expect(seriesRow).toContainText("Próxima:")
  await expect(
    seriesRow.getByRole("img", { name: "Reserva recurrente" })
  ).toBeVisible()
  await seriesRow.getByRole("button", { name: "Ver fechas" }).click()
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: "Sin pagar" })).toHaveCount(2)

  // Delete the first date on its own (the series row comes first).
  const deleteScope = page.getByRole("alertdialog", {
    name: "Eliminar reserva recurrente",
  })
  await openFromRow(page, rows.nth(1), "Eliminar", deleteScope)
  await expect(
    deleteScope.getByRole("radio", { name: "Esta reserva", exact: true })
  ).toBeChecked()
  await deleteScope.getByRole("button", { name: "Eliminar" }).click()
  await expect(deleteScope).toBeHidden()
  await expect(page.getByText("Reserva eliminada")).toBeVisible()
  await expect(seriesRow).toContainText("1 restante")

  // Then the series, from its row.
  const confirm = page.getByRole("alertdialog", { name: "¿Estás seguro?" })
  await openFromRow(page, seriesRow, "Eliminar serie", confirm)
  await confirm.getByRole("button", { name: "Eliminar serie" }).click()
  await expect(page.getByText("Serie eliminada")).toBeVisible()
  await expect(rows).toHaveCount(0)
})
