import { test, expect } from "@playwright/test"
import type { Locator, Page } from "@playwright/test"
import {
  dateKeyAhead,
  pickCalendarDay,
  selectOption,
  waitForDrawerSettled,
  waitForHydration,
  workerCourt,
  openRowMenu,
} from "./helpers"

// Opens the reservations page and the "New Reservation" drawer; returns the
// drawer dialog locator.
async function openNewReservation(page: Page): Promise<Locator> {
  await page.goto("/reservations")
  await waitForHydration(page)
  const trigger = page.getByRole("button", { name: "Nueva reserva" })
  const dialog = page.getByRole("dialog")
  // The drawer trigger can briefly miss a click while the route settles after
  // hydration; retry until the drawer is actually open.
  await expect(async () => {
    await trigger.click()
    await expect(dialog.getByLabel("Jugador")).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })
  await waitForDrawerSettled(page, dialog)
  return dialog
}

// Picks an open (non-Sunday) date a couple of days out.
async function pickOpenDate(page: Page, dialog: Locator): Promise<void> {
  await pickCalendarDay(page, dialog, await dateKeyAhead(page, 2))
}

let bookingSeq = 0

// Fills the New Reservation drawer and submits. Court is per-worker and the hour
// rotates per call so parallel/serial bookings never collide on a slot. Returns
// the customer name used (unique unless one is supplied).
async function createReservation(
  page: Page,
  opts: { hour?: string; customer?: string } = {}
): Promise<string> {
  const dialog = await openNewReservation(page)
  const customer =
    opts.customer ?? `E2E Rsv ${Date.now()}-${Math.floor(Math.random() * 1e4)}`
  const hour = opts.hour ?? String(9 + (bookingSeq++ % 13)).padStart(2, "0")

  await dialog.getByLabel("Jugador").fill(customer)
  await selectOption(page, dialog, "Pista", workerCourt())
  await pickOpenDate(page, dialog)
  await dialog.getByLabel("Hora de inicio").fill(`${hour}:00`)
  await selectOption(page, dialog, "Duración", "1 hora")
  await selectOption(page, dialog, "Pago", "Pagado")
  await dialog.getByRole("button", { name: "Crear reserva" }).click()
  return customer
}

test("creates a reservation within opening hours", async ({ page }) => {
  await createReservation(page)
  await expect(page.getByText("Reserva creada")).toBeVisible()
})

test("rejects a booking outside opening hours", async ({ page }) => {
  // 06:00 is before the default 08:00 opening time → server should reject.
  await createReservation(page, { hour: "06" })
  await expect(page.getByText(/fuera del horario de apertura/i)).toBeVisible()
})

test("rejects a booking on a closed day", async ({ page }) => {
  const dialog = await openNewReservation(page)
  await dialog.getByLabel("Jugador").fill(`E2E Closed ${Date.now()}`)
  await selectOption(page, dialog, "Pista", workerCourt())
  // The next Sunday — closed by default.
  const sundayKey = await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7))
    return d.toLocaleDateString()
  })
  await pickCalendarDay(page, dialog, sundayKey)
  await dialog.getByLabel("Hora de inicio").fill("10:00")
  await selectOption(page, dialog, "Duración", "1 hora")
  await selectOption(page, dialog, "Pago", "Pagado")
  await dialog.getByRole("button", { name: "Crear reserva" }).click()

  await expect(page.getByText(/cerrado ese día/i)).toBeVisible()
})

test("rejects a booking too far in advance", async ({ page }) => {
  const dialog = await openNewReservation(page)
  await dialog.getByLabel("Jugador").fill(`E2E Far ${Date.now()}`)
  await selectOption(page, dialog, "Pista", workerCourt())
  // 45 days ahead is beyond the default 30-day max-advance window.
  await pickCalendarDay(page, dialog, await dateKeyAhead(page, 45))
  await dialog.getByLabel("Hora de inicio").fill("10:00")
  await selectOption(page, dialog, "Duración", "1 hora")
  await selectOption(page, dialog, "Pago", "Pagado")
  await dialog.getByRole("button", { name: "Crear reserva" }).click()

  await expect(page.getByText(/más de 30 días de antelación/i)).toBeVisible()
})

test("enforces the per-customer booking limit", async ({ page }) => {
  const customer = `E2E Limit ${Date.now()}-${Math.floor(Math.random() * 1e4)}`
  // Default limit is 2 upcoming bookings per customer.
  await createReservation(page, { customer })
  await expect(page.getByText("Reserva creada")).toBeVisible()
  await createReservation(page, { customer })
  await expect(page.getByText("Reserva creada")).toBeVisible()

  // The third booking for the same customer must be rejected.
  await createReservation(page, { customer })
  await expect(page.getByText(/límite por jugador/i)).toBeVisible()
})

test("edits a reservation", async ({ page }) => {
  const customer = await createReservation(page)
  await expect(page.getByText("Reserva creada")).toBeVisible()

  await page.getByPlaceholder("Buscar reservas...").fill(customer)
  const row = page.getByRole("row", { name: new RegExp(customer) })
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Editar" }).click()

  const dialog = page.getByRole("dialog")
  const updated = `${customer} edited`
  await dialog.getByLabel("Jugador").fill(updated)
  await dialog.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Reserva actualizada")).toBeVisible()

  // Verify on a fresh load: the edit drawer's auto-close can be cancelled by the
  // post-save reload, leaving the (modal) drawer open and the table aria-hidden.
  await page.goto("/reservations")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar reservas...").fill(updated)
  await expect(
    page.getByRole("cell", { name: updated, exact: true })
  ).toBeVisible()
})

test("cancels a reservation", async ({ page }) => {
  const customer = await createReservation(page)
  await expect(page.getByText("Reserva creada")).toBeVisible()

  await page.getByPlaceholder("Buscar reservas...").fill(customer)
  const row = page.getByRole("row", { name: new RegExp(customer) })
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Eliminar" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Eliminar" })
    .click()

  await expect(page.getByText("Reserva eliminada")).toBeVisible()
})
