import { createHmac } from "node:crypto"
import { test, expect } from "@playwright/test"
import type { APIRequestContext, Page } from "@playwright/test"
import {
  COMMUNICATIONS_EVENTS_SECRET,
  DEFAULT_ORGANIZATION_ID,
  FAKE_COMMUNICATIONS_URL,
  loginAs,
  openDrawer,
  openRowMenu,
  PLATFORM_API_KEY,
  selectOption,
  SIGNED_OUT_STATE,
  waitForHydration,
} from "./helpers"

// Sending WhatsApp messages through the communications service, here the fake
// one Playwright starts (e2e/fake-communications.ts): a number from the
// platform API, a template through Meta's review (played by the specs), a
// broadcast, and a customer's log. Serial: each step builds on the last.
test.describe.configure({ mode: "serial" })

const SENDERS = `/api/platform/organizations/${DEFAULT_ORGANIZATION_ID}/whatsapp-senders`
const auth = { authorization: `Bearer ${PLATFORM_API_KEY}` }
const WABA_ID = "200000000000001"
// Unique per run, since the fake service outlives a local run's database.
const run = `${Date.now()}`
const PHONE_NUMBER_ID = `1${run}`
const TEMPLATE = `E2E Aviso ${run}`
const TEXT = `Hola {cliente}, hoy cerramos temprano (${run}).`

interface FakeTemplate {
  id: string
  body: string
  status: string
}

async function serviceTemplate(
  request: APIRequestContext
): Promise<FakeTemplate> {
  const res = await request.get(`${FAKE_COMMUNICATIONS_URL}/__test/templates`)
  const found = ((await res.json()) as FakeTemplate[]).find((t) =>
    t.body.includes(run)
  )
  if (!found) throw new Error("the template didn't reach the service")
  return found
}

function signed(body: string, now = Date.now()) {
  const timestamp = Math.floor(now / 1000)
  const signature = createHmac("sha256", COMMUNICATIONS_EVENTS_SECRET)
    .update(`${timestamp}.${body}`)
    .digest("hex")
  return {
    "content-type": "application/json",
    "x-communications-timestamp": String(timestamp),
    "x-communications-signature": `sha256=${signature}`,
  }
}

async function templateEvent(
  request: APIRequestContext,
  templateId: string,
  status: string,
  occurredAt: Date
) {
  const body = JSON.stringify({
    id: `template.status.${templateId}.${status}.${occurredAt.getTime()}`,
    type: "template.status",
    tenantId: DEFAULT_ORGANIZATION_ID,
    occurredAt: occurredAt.toISOString(),
    data: {
      templateId,
      status,
      category: "utility",
      rejectionReason: status === "rejected" ? "Contenido no permitido" : null,
    },
  })
  const res = await request.post("/api/communications/events", {
    headers: signed(body),
    data: body,
  })
  expect(res.status()).toBe(204)
}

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

async function templateRow(page: Page) {
  await page.goto("/communications/templates")
  await waitForHydration(page)
  await page.getByPlaceholder("Buscar plantillas...").fill(TEMPLATE)
  return page.getByRole("row", { name: new RegExp(TEMPLATE) })
}

test("the platform API registers the organization's shared number", async ({
  request,
}) => {
  expect((await request.get(SENDERS)).status()).toBe(404)

  const put = await request.put(`${SENDERS}/${PHONE_NUMBER_ID}`, {
    headers: auth,
    data: { wabaId: WABA_ID, displayPhone: "+54 9 11 5555 0000", clubId: null },
  })
  expect(put.status()).toBe(201)

  const list = await request.get(SENDERS, { headers: auth })
  expect((await list.json()) as unknown).toEqual({
    // The inbox spec adds North Branch's own number meanwhile.
    senders: expect.arrayContaining([
      expect.objectContaining({
        phoneNumberId: PHONE_NUMBER_ID,
        clubId: null,
        displayPhone: "+54 9 11 5555 0000",
      }),
    ]),
  })

  // The organization's numbers share one business account, and it has one
  // shared number.
  const otherWaba = await request.put(`${SENDERS}/9${run}`, {
    headers: auth,
    data: { wabaId: "300", displayPhone: "+1", clubId: null },
  })
  expect(otherWaba.status()).toBe(409)
  const secondShared = await request.put(`${SENDERS}/9${run}`, {
    headers: auth,
    data: { wabaId: WABA_ID, displayPhone: "+1", clubId: null },
  })
  expect(secondShared.status()).toBe(409)
  const unknownClub = await request.put(`${SENDERS}/9${run}`, {
    headers: auth,
    data: { wabaId: WABA_ID, displayPhone: "+1", clubId: "nope" },
  })
  expect(unknownClub.status()).toBe(404)
})

test("refuses events that aren't signed with the secret", async ({
  request,
}) => {
  const body = JSON.stringify({ id: "x" })
  const res = await request.post("/api/communications/events", {
    headers: { ...signed(body), "x-communications-signature": "sha256=00" },
    data: body,
  })
  expect(res.status()).toBe(401)
  const stale = await request.post("/api/communications/events", {
    headers: signed(body, Date.now() - 10 * 60_000),
    data: body,
  })
  expect(stale.status()).toBe(401)
})

test("asks for a template's event again before its submission is saved", async ({
  request,
}) => {
  // An event can beat the save of the submission it's about: a non-2xx
  // answer makes the service deliver it again.
  const body = JSON.stringify({
    id: `template.status.early.${run}`,
    type: "template.status",
    tenantId: DEFAULT_ORGANIZATION_ID,
    occurredAt: new Date().toISOString(),
    data: {
      templateId: `not-saved-yet-${run}`,
      status: "rejected",
      category: "marketing",
      rejectionReason: "Duplicate",
    },
  })
  const res = await request.post("/api/communications/events", {
    headers: signed(body),
    data: body,
  })
  expect(res.status()).toBe(409)
})

test("a template goes through WhatsApp's review", async ({ page, request }) => {
  await enableCommunications(page)
  await page.goto("/settings/organization")
  await expect(
    page.getByText("Número compartido por los clubes: +54 9 11 5555 0000.")
  ).toBeVisible()

  await page.goto("/communications/templates")
  await waitForHydration(page)
  const drawer = await openDrawer(page, "Nueva plantilla")
  await drawer.getByLabel("Nombre").fill(TEMPLATE)
  await selectOption(page, drawer, "Categoría", "Servicio")
  await drawer.getByLabel("Mensaje").fill(TEXT)
  await drawer.getByRole("button", { name: "Crear plantilla" }).click()
  await expect(page.getByText("Plantilla creada")).toBeVisible()

  let row = await templateRow(page)
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Enviar a revisión" }).click()
  await expect(page.getByText("Plantilla enviada a revisión")).toBeVisible()
  await expect(row.getByText("En revisión")).toBeVisible()
  const submitted = await serviceTemplate(request)
  expect(submitted.body).toBe(`Hola {{1}}, hoy cerramos temprano (${run}).`)

  // Actualizar estado reads Meta's verdict from the service.
  await request.post(
    `${FAKE_COMMUNICATIONS_URL}/__test/templates/${submitted.id}/status`,
    { data: { status: "approved" } }
  )
  await openRowMenu(page, row)
  await page.getByRole("menuitem", { name: "Actualizar estado" }).click()
  await expect(page.getByText("Estado actualizado")).toBeVisible()
  await expect(row.getByText("Aprobada")).toBeVisible()

  // Events apply in order: an older one that arrives late changes nothing.
  const now = Date.now()
  await templateEvent(
    request,
    submitted.id,
    "rejected",
    new Date(now - 3600_000)
  )
  await templateEvent(request, submitted.id, "paused", new Date(now + 1000))
  row = await templateRow(page)
  await expect(row.getByText("Pausada")).toBeVisible()
  await templateEvent(request, submitted.id, "approved", new Date(now + 2000))
  row = await templateRow(page)
  await expect(row.getByText("Aprobada")).toBeVisible()
})

test("a club sends a broadcast", async ({ page, request }) => {
  await page.goto("/communications/settings")
  await waitForHydration(page)
  const clubSwitch = page.getByRole("switch", {
    name: "Comunicaciones del club",
  })
  if ((await clubSwitch.getAttribute("aria-checked")) !== "true") {
    await clubSwitch.click()
    await expect(clubSwitch).toHaveAttribute("aria-checked", "true")
  }
  await expect(page.getByText("+54 9 11 5555 0000")).toBeVisible()

  await page.goto("/communications/campaigns")
  await waitForHydration(page)
  const drawer = await openDrawer(page, "Nuevo envío")
  await selectOption(page, drawer, "Plantilla", `${TEMPLATE} · Servicio`)
  await drawer.getByLabel("Clientes").fill("Carlos López")
  await drawer.getByLabel(/Carlos López/).check()
  await drawer.getByRole("button", { name: "Revisar" }).click()
  const summary = drawer.getByRole("region", { name: "Resumen del envío" })
  await expect(summary).toContainText("a 1 persona")
  // One utility message to an Argentine number: US$ 0,026.
  await expect(summary).toContainText(
    "Costo estimado de Meta: US$ 0,03 (1 mensaje)"
  )
  await expect(summary).toContainText(
    `Hola Carlos López, hoy cerramos temprano (${run}).`
  )
  await drawer.getByRole("button", { name: "Enviar a 1 persona" }).click()
  await expect(page.getByText("Envío en curso")).toBeVisible()
  await expect(page.getByRole("cell", { name: TEMPLATE })).toBeVisible()

  const res = await request.get(`${FAKE_COMMUNICATIONS_URL}/__test/messages`)
  const sent = (
    (await res.json()) as {
      contactId: string
      body: string
      metadata: Record<string, string>
    }[]
  ).filter((m) => m.body.includes(run))
  expect(sent).toHaveLength(1)
  expect(sent[0].contactId).toBe("5491123456789")
  expect(sent[0].metadata).toMatchObject({
    purpose: "broadcast",
    campaignName: TEMPLATE,
  })
})

test.describe("as a Manager", () => {
  test.use({ storageState: SIGNED_OUT_STATE })

  test("reads a customer's messages", async ({ page }) => {
    await loginAs(page, "diego@padelclub.com", "padel1234")
    await page.goto("/customers")
    await waitForHydration(page)
    await page.getByPlaceholder(/Buscar/).fill("Carlos López")
    const row = page.getByRole("row", { name: /Carlos López/ }).first()
    await openRowMenu(page, row)
    await page.getByRole("menuitem", { name: "Comunicaciones" }).click()
    const log = page.getByRole("dialog")
    await expect(
      log.getByText(`Hola Carlos López, hoy cerramos temprano (${run}).`)
    ).toBeVisible()
    await expect(log.getByText(`«${TEMPLATE}»`)).toBeVisible()
  })
})
