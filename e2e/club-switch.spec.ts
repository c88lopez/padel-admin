import { test, expect } from "@playwright/test"
import type { Page } from "@playwright/test"
import { saving, waitForHydration } from "./helpers"

// The admin is seeded as a member of both "Default Club" and "North Branch".
// Switching sets an http-only cookie on this test's context only (each test gets
// a fresh context from storageState), so it never leaks to other tests.

// A customer seeded only into Default Club — used to prove tenant scoping.
const DEFAULT_CUSTOMER = "Carlos López"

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

test("switching clubs rescopes tenant data", async ({ page }) => {
  await page.goto("/customers")
  await waitForHydration(page)

  // Default Club has the seeded roster.
  await page.getByPlaceholder("Buscar jugadores...").fill(DEFAULT_CUSTOMER)
  await expect(
    page.getByRole("cell", { name: DEFAULT_CUSTOMER, exact: true })
  ).toBeVisible()

  // Switch to North Branch — a separate tenant with no customers.
  await switchClub(page, "Default Club", "North Branch")
  await page.goto("/customers")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar jugadores...").fill(DEFAULT_CUSTOMER)
  await expect(
    page.getByRole("cell", { name: DEFAULT_CUSTOMER, exact: true })
  ).toHaveCount(0)

  // Switching back restores the Default Club's data.
  await switchClub(page, "North Branch", "Default Club")
  await page.goto("/customers")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar jugadores...").fill(DEFAULT_CUSTOMER)
  await expect(
    page.getByRole("cell", { name: DEFAULT_CUSTOMER, exact: true })
  ).toBeVisible()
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
