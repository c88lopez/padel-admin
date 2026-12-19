import { test, expect } from "@playwright/test"
import type { Locator, Page } from "@playwright/test"
import {
  openDrawer,
  openRowMenu,
  saving,
  useNorthBranch,
  waitForHydration,
} from "./helpers"

// A notifications ToggleRow renders the <Switch> and the title <p> as siblings'
// children of the row; from the title go up two levels to reach the switch.
function notifSwitch(page: Page, title: string): Locator {
  return page
    .getByText(title, { exact: true })
    .locator("xpath=../..")
    .getByRole("switch")
}

// A password-policy row renders the <Switch> and label <span> in the same parent.
function policySwitch(page: Page, label: string): Locator {
  return page
    .getByText(label, { exact: true })
    .locator("xpath=..")
    .getByRole("switch")
}

async function findUserRow(page: Page, text: string): Promise<Locator> {
  await page.goto("/settings/users")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar usuarios...").fill(text)
  return page.getByRole("row", { name: new RegExp(text) })
}

// The settings live in the database, shared by every spec running at the same
// time, so these tests change North Branch's and put the old values back. They
// run one at a time: each save writes a whole section, so two of them changing
// the security section at once would undo each other.
test.describe("club settings", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeEach(async ({ page, baseURL }) => {
    await useNorthBranch(page, baseURL)
  })

  test("general settings persist club profile and regional prefs", async ({
    page,
  }) => {
    await page.goto("/settings/general")
    await waitForHydration(page)

    // Text fields save on blur (no save button).
    const phone = page.getByLabel("Teléfono")
    await expect(phone).toBeVisible()
    const oldPhone = await phone.inputValue()
    const value = `+54 9 11 ${Date.now() % 100000000}`
    await phone.fill(value)
    await saving(page, () => phone.blur())

    // Time format is a toggle-button group; the active one gets border-primary.
    const twelve = page.getByRole("button", { name: "12 horas" })
    await saving(page, () => twelve.click())

    await page.reload()
    await waitForHydration(page)

    await expect(page.getByLabel("Teléfono")).toHaveValue(value)
    await expect(twelve).toHaveClass(/border-primary/)

    await page.getByLabel("Teléfono").fill(oldPhone)
    await saving(page, () => page.getByLabel("Teléfono").blur())
    await saving(page, () =>
      page.getByRole("button", { name: "24 horas" }).click()
    )
  })

  test("notification toggles persist across reloads", async ({ page }) => {
    await page.goto("/settings/notifications")
    await waitForHydration(page)

    const email = notifSwitch(page, "Correo electrónico")
    await expect(email).toBeVisible()
    const before = await email.getAttribute("aria-checked")
    const after = before === "true" ? "false" : "true"
    await saving(page, () => email.click())
    await expect(email).toHaveAttribute("aria-checked", after)

    await page.reload()
    await waitForHydration(page)
    await expect(notifSwitch(page, "Correo electrónico")).toHaveAttribute(
      "aria-checked",
      after
    )

    await saving(page, () => notifSwitch(page, "Correo electrónico").click())
  })

  test("password policy switches persist", async ({ page }) => {
    await page.goto("/settings/users")
    await waitForHydration(page)

    const symbol = policySwitch(page, "Requerir un símbolo")
    await expect(symbol).toBeVisible()
    const before = await symbol.getAttribute("aria-checked")
    const after = before === "true" ? "false" : "true"
    await saving(page, () => symbol.click())
    await expect(symbol).toHaveAttribute("aria-checked", after)

    await page.reload()
    await waitForHydration(page)
    await expect(policySwitch(page, "Requerir un símbolo")).toHaveAttribute(
      "aria-checked",
      after
    )

    await saving(page, () => policySwitch(page, "Requerir un símbolo").click())
  })

  test("new users must meet the club's password policy", async ({ page }) => {
    await page.goto("/settings/users")
    await waitForHydration(page)
    const minLength = page.getByLabel("Longitud mínima")
    const oldMin = await minLength.inputValue()
    await minLength.fill("14")
    await saving(page, () => minLength.blur())
    await page.reload()
    await waitForHydration(page)

    try {
      const dialog = await openDrawer(page, "Nuevo usuario")
      await dialog.getByLabel("Nombre completo").fill("Política Corta")
      await dialog
        .getByLabel("Correo electrónico")
        .fill(`policy-${Date.now()}@club.test`)
      await dialog.getByLabel("Contraseña temporal").fill("Sup3rSecret1!")
      await dialog.getByRole("button", { name: "Agregar usuario" }).click()
      await expect(
        dialog.getByText("La contraseña debe tener al menos 14 caracteres.")
      ).toBeVisible()
    } finally {
      await page.keyboard.press("Escape")
      await page.getByLabel("Longitud mínima").fill(oldMin)
      await saving(page, () => page.getByLabel("Longitud mínima").blur())
    }
  })
})

test("admin can create, edit, archive, and delete a user", async ({ page }) => {
  await page.goto("/settings/users")
  await waitForHydration(page)

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e4)}`
  const name = `E2E User ${suffix}`
  const email = `u${suffix}@e2e.test`.replace(/-/g, "")

  // Create
  const dialog = await openDrawer(page, "Nuevo usuario")
  await dialog.getByLabel("Nombre completo").fill(name)
  await dialog.getByLabel("Correo electrónico").fill(email)
  await dialog.getByLabel("Contraseña temporal").fill("Sup3rSecret1!")
  // Every user must belong to a club; select the first if the field is shown
  // (depends on the actor's club access).
  const clubButtons = dialog.locator("button[aria-pressed]")
  if (await clubButtons.count()) await clubButtons.first().click()
  await dialog.getByRole("button", { name: "Agregar usuario" }).click()
  await expect(page.getByText("Usuario creado")).toBeVisible()

  // Edit (search by email — stable across the name change)
  const updated = `${name} edited`
  let row = await findUserRow(page, email)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Editar" }).click()
  const editDialog = page.getByRole("dialog")
  await editDialog.getByLabel("Nombre completo").fill(updated)
  await editDialog.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Usuario actualizado")).toBeVisible()

  // Archive
  row = await findUserRow(page, email)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Archivar" }).click()
  await expect(page.getByText("Usuario archivado")).toBeVisible()

  // Delete
  row = await findUserRow(page, email)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Eliminar" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Eliminar" })
    .click()
  await expect(page.getByText("Usuario eliminado")).toBeVisible()

  await findUserRow(page, email)
  await expect(
    page.getByRole("cell", { name: email, exact: true })
  ).toHaveCount(0)
})

test("an Owner assigns any club of their organization", async ({ page }) => {
  await page.goto("/settings/users")
  await waitForHydration(page)

  // Clubs are provisioned through the platform API, never from Settings.
  await expect(page.getByRole("link", { name: "Clubes" })).toHaveCount(0)

  const dialog = await openDrawer(page, "Nuevo usuario")
  // An Admin also gets the Entrenador picker, so the role's is named.
  const role = dialog.getByRole("combobox", { name: "Rol" })
  await role.click()
  await expect(page.getByRole("option")).toHaveText([
    "Owner",
    "Admin",
    "Manager",
    "Entrenador",
    "Recepcionista",
    "Jugador",
  ])

  // Owner and Admin reach every club, so they get no club picker.
  await page.getByRole("option", { name: "Admin", exact: true }).click()
  await expect(dialog.getByText("Acceso a todos los clubes")).toBeVisible()
  await expect(dialog.locator("button[aria-pressed]")).toHaveCount(0)

  // Below Admin, the picker offers the organization's clubs (the platform API
  // spec may be adding its own meanwhile), never another organization's.
  await role.click()
  await page.getByRole("option", { name: "Manager", exact: true }).click()
  const clubs = dialog.locator("button[aria-pressed]")
  await expect(clubs.filter({ hasText: "Default Club" })).toHaveCount(1)
  await expect(clubs.filter({ hasText: "North Branch" })).toHaveCount(1)
  await expect(clubs.filter({ hasText: "Other Club" })).toHaveCount(0)
})
