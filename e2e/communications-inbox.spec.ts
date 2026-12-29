import { createHmac } from "node:crypto"
import { test, expect } from "@playwright/test"
import type { APIRequestContext, Page } from "@playwright/test"
import {
  COMMUNICATIONS_EVENTS_SECRET,
  DEFAULT_ORGANIZATION_ID,
  FAKE_COMMUNICATIONS_URL,
  organizationSender,
  useNorthBranch,
  waitForHydration,
} from "./helpers"

// The inbox (Comunicaciones → Conversaciones), the same from every club: a
// customer writes to the organization's number (through the fake service and a
// signed event), staff answer.
test.describe.configure({ mode: "serial" })

// Unique per run, since the fake service outlives a local run's database.
const run = `${Date.now()}`
const CONTACT = `54911${run.slice(-8)}`
const NAME = `Cliente Inbox ${run}`

function signed(body: string) {
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = createHmac("sha256", COMMUNICATIONS_EVENTS_SECRET)
    .update(`${timestamp}.${body}`)
    .digest("hex")
  return {
    "content-type": "application/json",
    "x-communications-timestamp": String(timestamp),
    "x-communications-signature": `sha256=${signature}`,
  }
}

async function customerWrites(
  request: APIRequestContext,
  senderId: string,
  body: string,
  contactId = CONTACT,
  contactName = NAME
) {
  const res = await request.post(`${FAKE_COMMUNICATIONS_URL}/__test/inbound`, {
    data: {
      tenantId: DEFAULT_ORGANIZATION_ID,
      senderId,
      contactId,
      contactName,
      body,
    },
  })
  const message = (await res.json()) as Record<string, unknown>
  const event = JSON.stringify({
    id: `message.received.${String(message.id)}`,
    type: "message.received",
    tenantId: DEFAULT_ORGANIZATION_ID,
    occurredAt: new Date().toISOString(),
    data: { message, replyTo: null },
  })
  const delivered = await request.post("/api/communications/events", {
    headers: signed(event),
    data: event,
  })
  expect(delivered.status()).toBe(204)
}

async function turnOn(page: Page, name: string, path: string) {
  await page.goto(path)
  await waitForHydration(page)
  const toggle = page.getByRole("switch", { name })
  if ((await toggle.getAttribute("aria-checked")) !== "true") {
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
  }
}

test("staff answer a customer who wrote to the organization's number", async ({
  page,
  request,
}) => {
  const senderId = await organizationSender(request)
  await turnOn(
    page,
    "Usar comunicaciones por WhatsApp",
    "/settings/organization"
  )

  await customerWrites(request, senderId, `¿Tienen pista el sábado? (${run})`)

  // The dashboard counts it, first thing on the page.
  await page.goto("/")
  await waitForHydration(page)
  const stats = page.getByRole("region", { name: "Conversaciones" })
  // At least this one: other specs' contacts count too.
  await expect(stats.getByText(/^[1-9]\d*$/).first()).toBeVisible()
  await expect(stats.getByText("contactos", { exact: true })).toBeVisible()
  await expect(stats.getByText("Contactos por día de la semana")).toBeVisible()
  // It keeps up while the page stays open: someone else writes.
  const contacts = stats.getByText("contactos", { exact: true }).locator("..")
  const before = Number.parseInt(await contacts.innerText(), 10)
  await customerWrites(
    request,
    senderId,
    `¿Y el domingo? (${run})`,
    `54922${run.slice(-8)}`,
    `Otro Inbox ${run}`
  )
  await expect
    .poll(async () => Number.parseInt(await contacts.innerText(), 10), {
      timeout: 15_000,
    })
    .toBeGreaterThan(before)
  await stats.getByRole("link", { name: "Ver conversaciones" }).click()
  await page.waitForURL("**/communications/conversations")

  await waitForHydration(page)
  const item = page
    .getByRole("navigation", { name: "Conversaciones" })
    .getByRole("button", { name: new RegExp(NAME) })
  await expect(item).toContainText("Necesita atención")
  await expect(item).toContainText("Sin cliente")
  await item.click()

  const pane = page.getByRole("region", { name: `Conversación con ${NAME}` })
  await expect(
    pane.getByText(`¿Tienen pista el sábado? (${run})`)
  ).toBeVisible()
  await expect(
    pane.getByText("Ningún cliente tiene este número.")
  ).toBeVisible()

  await pane.getByLabel("Respuesta").fill(`Sí, a las 10 (${run})`)
  await pane.getByRole("button", { name: "Enviar" }).click()
  await expect(pane.getByText(`Sí, a las 10 (${run})`)).toBeVisible()
  await expect(pane.getByText("La atiende el equipo")).toBeVisible()
  await expect(item).not.toContainText("Necesita atención")

  const res = await request.get(`${FAKE_COMMUNICATIONS_URL}/__test/messages`)
  const reply = (
    (await res.json()) as {
      direction: string
      contactId: string
      body: string
      metadata: Record<string, string>
    }[]
  ).find((m) => m.direction === "out" && m.body.includes(run))
  expect(reply).toMatchObject({
    contactId: CONTACT,
    metadata: { purpose: "staff" },
  })

  await pane.getByRole("button", { name: "Devolver al asistente" }).click()
  await expect(pane.getByText("La atiende el equipo")).toBeHidden()
})

test("BAJA opts the phone out and isn't flagged", async ({
  page,
  request,
  baseURL,
}) => {
  const senderId = await organizationSender(request)
  await customerWrites(request, senderId, "Baja")
  const res = await request.get(`${FAKE_COMMUNICATIONS_URL}/__test/messages`)
  const answer = (
    (await res.json()) as {
      contactId: string
      body: string
      metadata: Record<string, string>
    }[]
  ).find((m) => m.contactId === CONTACT && m.metadata.purpose === "keyword")
  expect(answer?.body).toContain("ALTA")

  // Another club is active: it is the same inbox.
  await useNorthBranch(page, baseURL)
  await page.goto("/communications/conversations")
  await waitForHydration(page)
  const item = page
    .getByRole("navigation", { name: "Conversaciones" })
    .getByRole("button", { name: new RegExp(NAME) })
  await expect(item).toContainText("Baja")
  await expect(item).not.toContainText("Necesita atención")
})
