import { expect } from "@playwright/test"
import type { APIRequestContext, Locator, Page } from "@playwright/test"

// Storage state for specs that start signed out.
export const SIGNED_OUT_STATE = { cookies: [], origins: [] }

// Key for the hidden platform API on the E2E server (see playwright.config.ts).
export const PLATFORM_API_KEY =
  process.env.PLATFORM_API_KEY ?? "e2e-platform-key-not-for-production"

// The fake communications service the E2E server calls
// (e2e/fake-communications.ts), its key, and the secret the specs sign the
// app's events with.
export const FAKE_COMMUNICATIONS_URL = "http://localhost:3105"
export const COMMUNICATIONS_API_KEY = "e2e-communications-key"
export const COMMUNICATIONS_EVENTS_SECRET = "e2e-events-secret"

// The organization migration 0026 creates; the suite runs on its host.
export const DEFAULT_ORGANIZATION_ID = "00000000-0000-0000-0000-00000000a001"

// The platform API's clubs of the default organization.
export const PLATFORM_CLUBS = `/api/platform/organizations/${DEFAULT_ORGANIZATION_ID}/clubs`

// The origin of another organization's host (or, with no slug, the bare host)
// on the e2e server, e.g. http://other.localhost:3100.
export function organizationOrigin(
  baseURL: string | undefined,
  slug: string | null
): string {
  const url = new URL(baseURL ?? "")
  const host = url.hostname.split(".").slice(1).join(".")
  return `${url.protocol}//${slug ? `${slug}.` : ""}${host}:${url.port}`
}

// SSR serves interactive-looking HTML before React hydrates. Clicking a button
// (e.g. "Sign in") before hydration triggers a native form submit instead of the
// JS handler. Wait until React has attached to the DOM (it adds `__reactFiber$…`
// / `__reactProps$…` keys on hydration) before interacting.
export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const nodes = document.querySelectorAll("button, form, input")
    for (const node of nodes) {
      for (const key in node) {
        if (
          key.startsWith("__reactFiber$") ||
          key.startsWith("__reactProps$")
        ) {
          return true
        }
      }
    }
    return false
  })
}

// Signs in via the login form and waits for the dashboard. Retries the whole
// flow because a cold Vite/SSR load can drop the first click (see auth.setup).
// `origin` picks another organization's host (default: the suite's).
export async function loginAs(
  page: Page,
  email: string,
  password: string,
  origin = ""
): Promise<void> {
  await page.goto(`${origin}/login`)
  await expect(async () => {
    if (new URL(page.url()).pathname !== "/login") return // already signed in
    await waitForHydration(page)
    await page.getByLabel("Correo electrónico").fill(email)
    await page.getByLabel("Contraseña", { exact: true }).fill(password)
    await page.getByRole("button", { name: "Iniciar sesión" }).click()
    await page.waitForURL((url) => url.pathname === "/", { timeout: 8000 })
  }).toPass({ timeout: 60_000 })
}

// Clicks a trigger button and waits for the drawer/dialog to open. The trigger
// can briefly miss a click while the route settles after hydration, so retry.
export async function openDrawer(
  page: Page,
  triggerName: string | RegExp
): Promise<Locator> {
  const trigger = page.getByRole("button", { name: triggerName })
  const dialog = page.getByRole("dialog")
  await expect(async () => {
    await trigger.click()
    await expect(dialog).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })
  await waitForDrawerSettled(page, dialog)
  return dialog
}

// Waits for a right-side drawer's slide-in to finish. Interacting mid-animation
// can land a click on the overlay behind the still-moving panel and dismiss the
// drawer, so we poll until its position stops changing.
export async function waitForDrawerSettled(
  page: Page,
  dialog: Locator
): Promise<void> {
  await expect(async () => {
    const a = await dialog.boundingBox()
    await page.waitForTimeout(120)
    const b = await dialog.boundingBox()
    expect(
      a !== null &&
        b !== null &&
        Math.abs(a.x - b.x) < 1 &&
        Math.abs(a.y - b.y) < 1
    ).toBeTruthy()
  }).toPass({ timeout: 5000 })
}

// Picks an option from a shadcn/Radix <Select> by its field label, then waits for
// the dropdown to close so its overlay can't swallow the next interaction.
export async function selectOption(
  page: Page,
  scope: Locator,
  label: string | RegExp,
  optionName: string
): Promise<void> {
  await scope.getByLabel(label).click()
  const option = page.getByRole("option", { name: optionName, exact: true })
  await option.click()
  await option.waitFor({ state: "hidden" })
}

// Selects the first available option of a <Select> by its field label.
export async function selectFirstOption(
  page: Page,
  scope: Locator,
  label: string | RegExp
): Promise<void> {
  await scope.getByLabel(label).click()
  const option = page.getByRole("option").first()
  await option.click()
  await option.waitFor({ state: "hidden" })
}

// Opens a table row's actions menu (its last button). A toast from the action
// before can sit over the row's button, and Sonner pauses toasts while the
// pointer is over them, so a click retrying on it would hold the toast open for
// good: move the pointer away and let toasts close first.
export async function openRowMenu(page: Page, row: Locator): Promise<void> {
  await page.mouse.move(0, 0)
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, {
    timeout: 10_000,
  })
  await row.getByRole("button").last().click()
}

// A distinct court per parallel Playwright worker so reservation/class tests
// never double-book the same court+time slot. The parallel index (unlike the
// worker index) stays below the worker count and is reused by a worker that
// replaces a failed one, so it never wraps onto a court another live worker
// uses. The Default Club has 4 courts, one per local worker.
export function workerCourt(): string {
  const worker = Number(process.env.TEST_PARALLEL_INDEX ?? 0)
  return `Pista ${(worker % 4) + 1}`
}

// A seeded coach per parallel worker, for the same reason: a coach teaches one
// class at a time, in any club, so workers sharing one would clash.
const WORKER_COACHES = [
  "Elena Vidal",
  "Jorge Salinas",
  "Marcos Delgado",
  "Patricia Ríos",
]

export function workerCoach(): string {
  const worker = Number(process.env.TEST_PARALLEL_INDEX ?? 0)
  return WORKER_COACHES[worker % WORKER_COACHES.length]
}

// A phone number no other coach has: the phone identifies a coach in the
// organization.
export function uniquePhone(): string {
  const digits = `${Date.now()}${Math.floor(Math.random() * 1e4)}`.slice(-10)
  return `+54 9 ${digits}`
}

// Computes the Spanish date string (matching the calendar's data-day attribute) a
// number of days ahead, optionally skipping Sundays (closed by default).
export function dateKeyAhead(
  page: Page,
  daysAhead: number,
  skipSunday = true
): Promise<string> {
  return page.evaluate(
    (opts) => {
      const d = new Date()
      d.setDate(d.getDate() + opts.daysAhead)
      if (opts.skipSunday) while (d.getDay() === 0) d.setDate(d.getDate() + 1)
      return d.toLocaleDateString("es")
    },
    { daysAhead, skipSunday }
  )
}

// Opens a labelled date Popover, navigates forward to the day matching `key`,
// selects it, and dismisses the popover. Gating the open on aria-expanded avoids
// re-clicking (toggling closed) a popover that is mid-open.
export async function pickCalendarDay(
  page: Page,
  scope: Locator,
  key: string,
  dateLabel = "Fecha"
): Promise<void> {
  const dateButton = scope.getByLabel(dateLabel)
  const days = page.locator("[data-day]")
  await expect(async () => {
    if ((await dateButton.getAttribute("aria-expanded")) !== "true") {
      await dateButton.click()
    }
    await expect(days.first()).toBeVisible({ timeout: 3000 })
  }).toPass({ timeout: 20_000 })

  const target = page.locator(`[data-day="${key}"]`)
  for (let i = 0; i < 18 && (await target.count()) === 0; i++) {
    await page.getByRole("button", { name: /siguiente/i }).click()
  }
  await target.first().click()
  // The calendar doesn't auto-close on select; dismiss it so its overlay doesn't
  // swallow the next field's click.
  await page.keyboard.press("Escape")
  await expect(days.first()).toBeHidden()
}

// North Branch (seeded). Specs that change club-wide settings work there, so
// they don't race the many specs that run in the Default Club at the same time.
export const NORTH_CLUB_ID = "00000000-0000-0000-0000-000000000002"

// Makes North Branch the active club for this test's browser context only.
export async function useNorthBranch(
  page: Page,
  baseURL: string | undefined
): Promise<void> {
  await page
    .context()
    .addCookies([
      { name: "active_club_id", value: NORTH_CLUB_ID, url: baseURL ?? "" },
    ])
}

const SENDERS = `/api/platform/organizations/${DEFAULT_ORGANIZATION_ID}/whatsapp-senders`
export const ORGANIZATION_PHONE = "+54 9 11 5555 0000"

// The organization's number for every club, through the platform API. There's
// only one, so the specs that need it share it, whichever registers it first (two
// at once make one of them answer 409: it asks again). Returns its id.
export async function organizationSender(
  request: APIRequestContext
): Promise<string> {
  let id = ""
  await expect(async () => {
    const put = await request.put(`${SENDERS}/1000000000001`, {
      headers: { authorization: `Bearer ${PLATFORM_API_KEY}` },
      data: { wabaId: "200000000000001", displayPhone: ORGANIZATION_PHONE },
    })
    expect([200, 201]).toContain(put.status())
    id = ((await put.json()) as { id: string }).id
  }).toPass({ timeout: 10_000 })
  return id
}

// Runs an action that saves through a server function, and waits for the save
// to finish (e.g. before reloading the page to check it stuck).
export async function saving(
  page: Page,
  action: () => Promise<void>
): Promise<void> {
  const saved = page.waitForResponse(
    (r) => r.url().includes("/_serverFn/") && r.request().method() === "POST"
  )
  await action()
  await saved
}
