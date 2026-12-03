import { test, expect } from "@playwright/test"
import type { Page } from "@playwright/test"
import { saving, waitForHydration } from "./helpers"

// The admin is seeded as a member of both "Default Club" and "North Branch".
// Switching sets an http-only cookie on this test's context only (each test gets
// a fresh context from storageState), so it never leaks to other tests.

// A customer seeded into the organization, and a booking of theirs seeded only
// into Default Club: customers are shared by the clubs, bookings aren't.
const DEFAULT_CUSTOMER = "Carlos López"
const DEFAULT_BOOKING = "Maria García"

// Opens the sidebar club switcher (its trigger shows the active club name) and
// selects another club, waiting for the brand to reflect the change.
async function switchClub(
  page: Page,
  fromName: string,
  toName: string
): Promise<void> {
  await page
    .getByRole("button", { name: new RegExp(fromName) })
    .first()
    .click()
  await page.getByRole("menuitem", { name: toName }).click()
  await expect(
    page.getByRole("button", { name: new RegExp(toName) }).first()
  ).toBeVisible()
}

test("lists every accessible club in the switcher", async ({ page }) => {
  await page.goto("/")
  await waitForHydration(page)

  await page
    .getByRole("button", { name: /Default Club/ })
    .first()
    .click()
  await expect(
    page.getByRole("menuitem", { name: "Default Club" })
  ).toBeVisible()
  await expect(
    page.getByRole("menuitem", { name: "North Branch" })
  ).toBeVisible()
})

test("switching clubs rescopes club data but keeps the organization's customers", async ({
  page,
}) => {
  const seesBooking = async () => {
    await page.goto("/reservations")
    await waitForHydration(page)
    await page.getByPlaceholder("Buscar reservas...").fill(DEFAULT_BOOKING)
    return page.getByRole("cell", { name: DEFAULT_BOOKING, exact: true })
  }
  const seesCustomer = async () => {
    await page.goto("/customers")
    await waitForHydration(page)
    await page.getByPlaceholder("Buscar jugadores...").fill(DEFAULT_CUSTOMER)
    return page.getByRole("cell", { name: DEFAULT_CUSTOMER, exact: true })
  }

  // Default Club has the seeded booking.
  await expect((await seesBooking()).first()).toBeVisible()

  // North Branch has no bookings, but the same customers.
  await page.goto("/")
  await waitForHydration(page)
  await switchClub(page, "Default Club", "North Branch")
  await expect(await seesBooking()).toHaveCount(0)
  await expect(await seesCustomer()).toBeVisible()

  // Switching back restores the Default Club's data.
  await switchClub(page, "North Branch", "Default Club")
  await expect((await seesBooking()).first()).toBeVisible()
})

test("changing a club's accent updates its sidebar brand color", async ({
  page,
}) => {
  await page.goto("/settings/general")
  await waitForHydration(page)

  // The active club's brand avatar in the sidebar is drawn in the club's
  // accent (initials "DC" for Default Club).
  const trigger = page.getByRole("button", { name: /Default Club/ }).first()
  const avatar = trigger.getByText("DC", { exact: true })
  const avatarBg = () =>
    avatar.evaluate((el) => getComputedStyle(el).backgroundColor)

  // The "Blue" accent swatch (see ACCENT_COLORS) — resolve it to the rgb the
  // browser actually renders so the comparison is exact and engine-agnostic.
  const expectedBlue = await page.evaluate((swatch) => {
    const probe = document.createElement("div")
    probe.style.backgroundColor = swatch
    document.body.appendChild(probe)
    const value = getComputedStyle(probe).backgroundColor
    probe.remove()
    return value
  }, "oklch(0.546 0.183 262.9)")

  const before = await avatarBg()
  expect(before).not.toBe(expectedBlue)

  await saving(page, () => page.getByRole("button", { name: "Blue" }).click())
  await expect.poll(avatarBg).toBe(expectedBlue)

  // The current page's sidebar item is filled with the club's color too.
  const activeItemBg = () =>
    page
      .locator('[data-sidebar="menu-button"][data-active="true"]')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect.poll(activeItemBg).toBe(expectedBlue)

  // The accent is saved for the club, so it survives a reload.
  await page.reload()
  await waitForHydration(page)
  await expect.poll(avatarBg).toBe(expectedBlue)

  // Put the seeded accent back: it's shared with every other spec.
  await saving(page, () => page.getByRole("button", { name: "Green" }).click())
})
