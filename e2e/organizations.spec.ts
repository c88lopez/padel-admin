import { test, expect } from "@playwright/test"
import type { Page } from "@playwright/test"
import {
  PLATFORM_API_KEY,
  SIGNED_OUT_STATE,
  loginAs,
  openDrawer,
  organizationOrigin,
  saving,
  waitForHydration,
} from "./helpers"

// The demo seed adds a second organization on other.<host> ("Otra
// organización", with "Other Club"). Its Owner has the default Owner's email
// with another password.
const OWNER_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "admin@club.test"
const DEFAULT_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "admin1234"
const OTHER_PASSWORD = "other1234"
const DEFAULT_CLUB_ID = "00000000-0000-0000-0000-000000000001"

// Each list page with a row the default organization's demo seed puts in
// Default Club, and one the other organization's puts in Other Club.
const PAGES = [
  {
    path: "/customers",
    search: "Buscar jugadores...",
    mine: "Carlos López",
    theirs: "Olga Otraorg",
  },
  {
    path: "/reservations",
    search: "Buscar reservas...",
    mine: "Maria García",
    theirs: "Olga Otraorg",
  },
  {
    path: "/coaches",
    search: "Buscar entrenadores...",
    mine: "Marcos Delgado",
    theirs: "Oscar Otraorg",
  },
  {
    path: "/coaches/classes",
    search: "Buscar clases...",
    mine: "Marcos Delgado",
    theirs: "Oscar Otraorg",
  },
  {
    path: "/inventory",
    search: "Buscar productos...",
    mine: "Water Bottle (500ml)",
    theirs: "Bolas Otraorg",
  },
  {
    path: "/inventory/sales-log",
    search: "Buscar ventas...",
    mine: "Water Bottle (500ml)",
    theirs: "Bolas Otraorg",
    // A sale's collapsed row only summarises it ("2 artículos"), so any sale
    // the search finds counts.
    row: /artículo/,
  },
  {
    path: "/tournaments",
    search: "Buscar torneos...",
    mine: "Summer Open 2026",
    theirs: "Torneo Otraorg",
  },
]

// Every marker of one side, for whole-page checks.
const DEFAULT_MARKERS = [...new Set(PAGES.map((p) => p.mine))]
const OTHER_MARKERS = [...new Set(PAGES.map((p) => p.theirs))]

function rowWith(page: Page, text: string, row?: RegExp) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return page.getByRole("row", { name: row ?? new RegExp(escaped) })
}

// On every list page, searching finds this organization's row and never the
// other's. `side` picks which.
async function expectOnlyOwnRows(
  page: Page,
  origin: string,
  side: "mine" | "theirs"
) {
  const foreignSide = side === "mine" ? "theirs" : "mine"
  for (const entry of PAGES) {
    await page.goto(`${origin}${entry.path}`)
    await waitForHydration(page)
    const search = page.getByPlaceholder(entry.search)
    await search.fill(entry[side])
    await expect(
      rowWith(page, entry[side], entry.row).first(),
      entry.path
    ).toBeVisible()
    await search.fill(entry[foreignSide])
    await expect(
      rowWith(page, entry[foreignSide], entry.row),
      entry.path
    ).toHaveCount(0)
  }
}

// Pages that show data without a search: none of the other side's markers.
async function expectNoneOf(page: Page, origin: string, markers: string[]) {
  for (const path of [
    "/",
    "/inventory/dashboard",
    ...PAGES.map((p) => p.path),
  ]) {
    await page.goto(`${origin}${path}`)
    await waitForHydration(page)
    for (const marker of markers) {
      await expect(
        page.locator("body"),
        `${path}: ${marker}`
      ).not.toContainText(marker)
    }
  }
}

// The add-product drawer's catalog search finds nothing named `name`: the
// other organization's products never show in this one's catalog.
async function expectCatalogLacks(page: Page, origin: string, name: string) {
  await page.goto(`${origin}/inventory`)
  await waitForHydration(page)
  const dialog = await openDrawer(page, "Agregar producto")
  await dialog.getByLabel("Buscar en el catálogo").fill(name)
  await expect(
    dialog.getByText("Ningún producto del catálogo coincide.")
  ).toBeVisible()
}

// Other Club's id, through the platform API (it's generated at seed time).
async function otherClubId(page: Page): Promise<string> {
  const headers = { authorization: `Bearer ${PLATFORM_API_KEY}` }
  const organizations = (await (
    await page.request.get("/api/platform/organizations", { headers })
  ).json()) as { id: string; slug: string }[]
  const other = organizations.find((o) => o.slug === "other")
  if (!other) throw new Error("The demo seed has no other organization.")
  const clubs = (await (
    await page.request.get(`/api/platform/organizations/${other.id}/clubs`, {
      headers,
    })
  ).json()) as { id: string; name: string }[]
  const club = clubs.find((c) => c.name === "Other Club")
  if (!club) throw new Error("The other organization has no Other Club.")
  return club.id
}

test("only an active organization's host serves the app", async ({
  request,
  baseURL,
}) => {
  const bare = organizationOrigin(baseURL, null)
  expect((await request.get(`${bare}/login`)).status()).toBe(404)
  expect(
    (await request.get(`${organizationOrigin(baseURL, "nope")}/login`)).status()
  ).toBe(404)
  // The probes answer on any host.
  expect((await request.get(`${bare}/api/healthz`)).status()).toBe(200)
})

test("a session only works on its own organization's host", async ({
  page,
  baseURL,
}) => {
  // Replay the default organization's session cookies on the other host.
  const other = organizationOrigin(baseURL, "other")
  const cookies = await page.context().cookies()
  expect(cookies.length).toBeGreaterThan(0)
  await page
    .context()
    .addCookies(cookies.map(({ name, value }) => ({ name, value, url: other })))
  await page.goto(`${other}/`)
  await expect(page).toHaveURL(/\/login$/)
  expect(page.url().startsWith(other)).toBe(true)
})

test("a request with a session cookie must come from its own host", async ({
  page,
  baseURL,
}) => {
  const foreign = { origin: organizationOrigin(baseURL, "other") }
  // A REST route that accepts sessions, and a Better Auth endpoint.
  const create = await page.request.post("/api/users", {
    headers: foreign,
    data: {
      name: "Cross Origin",
      email: `cross-${Date.now()}@e2e.test`,
      role: "Manager",
      password: "Sup3rSecret1",
    },
  })
  expect(create.status()).toBe(403)
  const signOut = await page.request.post("/api/auth/sign-out", {
    headers: foreign,
  })
  expect(signOut.status()).toBe(403)

  // The session survived: the app still opens.
  await page.goto("/")
  await expect(page).toHaveURL(`${baseURL}/`)
})

test("the default organization never shows the other's data", async ({
  page,
  baseURL,
}) => {
  const origin = baseURL ?? ""
  await expectOnlyOwnRows(page, origin, "mine")
  await expectNoneOf(page, origin, OTHER_MARKERS)
  await expectCatalogLacks(page, origin, "Bolas Otraorg")
})

test("a club cookie naming another organization's club is ignored", async ({
  page,
  baseURL,
}) => {
  const origin = baseURL ?? ""
  await page
    .context()
    .addCookies([
      { name: "active_club_id", value: await otherClubId(page), url: origin },
    ])
  await page.goto(`${origin}/customers`)
  await waitForHydration(page)
  await expect(page.getByText("Other Club")).toHaveCount(0)
  await expectNoneOf(page, origin, OTHER_MARKERS)
})

test.describe("another organization", () => {
  test.use({ storageState: SIGNED_OUT_STATE })
  test.describe.configure({ mode: "serial" })

  test("has its own logins, clubs and users", async ({ page, baseURL }) => {
    const other = organizationOrigin(baseURL, "other")
    await page.goto(`${other}/login`)
    await waitForHydration(page)
    await expect(
      page.getByText("Inicia sesión en Otra organización")
    ).toBeVisible()

    // The same email, with the default organization's password, fails here.
    await page.getByLabel("Correo electrónico").fill(OWNER_EMAIL)
    await page.getByLabel("Contraseña", { exact: true }).fill(DEFAULT_PASSWORD)
    await page.getByRole("button", { name: "Iniciar sesión" }).click()
    await expect(
      page.getByText("Correo o contraseña no válidos.")
    ).toBeVisible()

    await loginAs(page, OWNER_EMAIL, OTHER_PASSWORD, other)
    await expect(page.getByText("Other Club").first()).toBeVisible()
    await expect(page.getByText("Default Club")).toHaveCount(0)

    // Its users page lists only its own users.
    await page.goto(`${other}/settings/users`)
    await waitForHydration(page)
    await expect(
      page.getByRole("cell", { name: OWNER_EMAIL, exact: true })
    ).toBeVisible()
    await expect(
      page.getByRole("cell", { name: "ana@padelclub.com", exact: true })
    ).toHaveCount(0)
  })

  test("never shows the default organization's data", async ({
    page,
    baseURL,
  }) => {
    const other = organizationOrigin(baseURL, "other")
    await loginAs(page, OWNER_EMAIL, OTHER_PASSWORD, other)
    await expectOnlyOwnRows(page, other, "theirs")
    await expectNoneOf(page, other, DEFAULT_MARKERS)
    await expectCatalogLacks(page, other, "Water Bottle")

    // Not even when its club cookie names the default organization's club.
    await page
      .context()
      .addCookies([
        { name: "active_club_id", value: DEFAULT_CLUB_ID, url: other },
      ])
    await expectNoneOf(page, other, [...DEFAULT_MARKERS, "Default Club"])
  })

  test("renames itself in Settings → Organización", async ({
    page,
    baseURL,
  }) => {
    const other = organizationOrigin(baseURL, "other")
    await loginAs(page, OWNER_EMAIL, OTHER_PASSWORD, other)
    await page.goto(`${other}/settings/organization`)
    await waitForHydration(page)

    const name = page.getByLabel("Nombre de la organización")
    await expect(name).toHaveValue("Otra organización")
    try {
      await name.fill("Otra organización renombrada")
      await saving(page, () => name.blur())
      await page.reload()
      await waitForHydration(page)
      await expect(name).toHaveValue("Otra organización renombrada")
    } finally {
      await name.fill("Otra organización")
      await saving(page, () => name.blur())
    }
  })
})
