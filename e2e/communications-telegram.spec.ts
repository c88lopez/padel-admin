import { createHmac } from "node:crypto"
import { test, expect } from "@playwright/test"
import type { APIRequestContext, Page } from "@playwright/test"
import {
  COMMUNICATIONS_EVENTS_SECRET,
  DEFAULT_ORGANIZATION_ID,
  FAKE_COMMUNICATIONS_URL,
  openDrawer,
  openRowMenu,
  PLATFORM_API_KEY,
  selectOption,
  uniquePhone,
  waitForHydration,
} from "./helpers"

// Telegram through the communications service (the fake one, e2e/
// fake-communications.ts): the organization's bot from the platform API, a
// customer linking with their personal link, a broadcast that reaches them
// on Telegram before WhatsApp approves the template, their log, and the bot
// being blocked. The specs play the service's part by posting signed events.
// Serial: each step builds on the last.
test.describe.configure({ mode: "serial" })

const BOT = `/api/platform/organizations/${DEFAULT_ORGANIZATION_ID}/telegram-bot`
const auth = { authorization: `Bearer ${PLATFORM_API_KEY}` }
// Unique per run: the fake service outlives a local run's database.
const run = `${Date.now()}`
const CHAT_ID = run.slice(-9)
const CUSTOMER = `E2E Telegram ${run}`
const TEMPLATE = `E2E Telegram ${run}`

interface FakeMessage {
  channel: string
  contactId: string
  body: string
  buttons: { label: string; payload: string }[]
  requestContact: string | null
  metadata: Record<string, string>
}

async function messagesTo(request: APIRequestContext, chatId: string) {
  const res = await request.get(`${FAKE_COMMUNICATIONS_URL}/__test/messages`)
  return ((await res.json()) as FakeMessage[]).filter(
    (m) => m.channel === "telegram" && m.contactId === chatId
  )
}

async function postEvent(
  request: APIRequestContext,
  type: string,
  data: object
) {
  const body = JSON.stringify({
    id: `${type}.${run}.${Math.random()}`,
    type,
    tenantId: DEFAULT_ORGANIZATION_ID,
    occurredAt: new Date().toISOString(),
    data,
  })
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = createHmac("sha256", COMMUNICATIONS_EVENTS_SECRET)
    .update(`${timestamp}.${body}`)
    .digest("hex")
  const res = await request.post("/api/communications/events", {
    headers: {
      "content-type": "application/json",
      "x-communications-timestamp": String(timestamp),
      "x-communications-signature": `sha256=${signature}`,
    },
    data: body,
  })
  expect(res.status()).toBe(204)
}

let botId = ""

// What the customer does in Telegram, as the service reports it.
const customerWrites = (
  request: APIRequestContext,
  fields: { kind?: string; body?: string; buttonPayload?: string | null }
) =>
  postEvent(request, "message.received", {
    message: {
      id: `in-${run}-${Math.random()}`,
      senderId: botId,
      channel: "telegram",
      direction: "in",
      contactId: CHAT_ID,
      contactName: "E2E",
      kind: "text",
      body: "",
      buttonPayload: null,
      ...fields,
    },
    replyTo: null,
  })

async function enableCommunications(page: Page) {
  await page.goto("/settings/organization")
  await waitForHydration(page)
  const toggle = page.getByRole("switch", {
    name: /Usar comunicaciones por WhatsApp/,
  })
  if ((await toggle.getAttribute("aria-checked")) !== "true") {
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
  }
}

async function openTelegram(page: Page) {
  await page.goto("/customers")
  await waitForHydration(page)
  await page.getByPlaceholder(/Buscar/).fill(CUSTOMER)
  await openRowMenu(page, page.getByRole("row", { name: new RegExp(CUSTOMER) }))
  await page.getByRole("menuitem", { name: "Telegram" }).click()
  return page.getByRole("dialog", { name: `Telegram de ${CUSTOMER}` })
}

test("the platform API registers the organization's bot", async ({
  page,
  request,
}) => {
  const refused = await request.put(BOT, {
    headers: auth,
    data: { botToken: "bad-token" },
  })
  expect(refused.status(), await refused.text()).toBe(400)

  const put = await request.put(BOT, {
    headers: auth,
    data: { botToken: "123:e2e", label: "Bot" },
  })
  expect([200, 201]).toContain(put.status())
  const got = await request.get(BOT, { headers: auth })
  const bot = (await got.json()) as { id: string; username: string }
  expect(bot.username).toBe("e2e_padel_bot")
  botId = bot.id

  await enableCommunications(page)
  await expect(
    page.getByText("Bot de Telegram: @e2e_padel_bot.", { exact: false })
  ).toBeVisible()
})

test("a customer links Telegram with their personal link", async ({
  page,
  request,
}) => {
  await page.goto("/customers")
  await waitForHydration(page)
  const drawer = await openDrawer(page, "Nuevo jugador")
  await drawer.getByLabel("Nombre completo").fill(CUSTOMER)
  await drawer.getByLabel("Correo electrónico").fill(`t${run}@e2e.test`)
  await drawer.getByLabel("Teléfono").fill(uniquePhone())
  await selectOption(page, drawer, "Género", "Masculino")
  await selectOption(page, drawer, "Categoría", "C4")
  await drawer.getByRole("button", { name: "Agregar jugador" }).click()
  await expect(page.getByText("Jugador creado")).toBeVisible()

  let dialog = await openTelegram(page)
  await expect(dialog.getByText("Todavía no vinculó Telegram.")).toBeVisible()
  await expect(
    dialog.getByRole("img", { name: "Código QR del link de Telegram" })
  ).toBeVisible()
  const link = await dialog.getByLabel("Link de Telegram").inputValue()
  expect(link).toMatch(/^https:\/\/t\.me\/e2e_padel_bot\?start=[\w-]{43}$/)
  const token = new URL(link).searchParams.get("start")

  // Opening the link sends the bot "/start <token>".
  await customerWrites(request, { body: `/start ${token}` })
  const [hello] = await messagesTo(request, CHAT_ID)
  expect(hello.body).toContain("¡Hola, E2E!")
  expect(hello.buttons.map((b) => b.payload)).toEqual([
    "consent:yes",
    "consent:no",
  ])
  await customerWrites(request, {
    kind: "button_reply",
    buttonPayload: "consent:yes",
  })

  await page.keyboard.press("Escape")
  dialog = await openTelegram(page)
  await expect(dialog.getByLabel("Estado de Telegram")).toContainText(
    "Acepta promociones"
  )
})

test("a broadcast reaches them on Telegram before WhatsApp approves it", async ({
  page,
  request,
}) => {
  await page.goto("/communications/settings")
  await waitForHydration(page)
  const clubSwitch = page.getByRole("switch", {
    name: "Comunicaciones del club",
  })
  if ((await clubSwitch.getAttribute("aria-checked")) !== "true") {
    await clubSwitch.click()
    await expect(clubSwitch).toHaveAttribute("aria-checked", "true")
  }

  await page.goto("/communications/templates")
  await waitForHydration(page)
  const editor = await openDrawer(page, "Nueva plantilla")
  await editor.getByLabel("Nombre").fill(TEMPLATE)
  await selectOption(page, editor, "Categoría", "Promoción")
  await editor.getByLabel("Mensaje").fill(`Hola {cliente}, promo ${run}.`)
  await editor.getByRole("button", { name: "Crear plantilla" }).click()
  await expect(page.getByText("Plantilla creada")).toBeVisible()

  await page.goto("/communications/campaigns")
  await waitForHydration(page)
  const drawer = await openDrawer(page, "Nuevo envío")
  await selectOption(
    page,
    drawer,
    "Plantilla",
    `${TEMPLATE} · Promoción · solo Telegram hasta que WhatsApp la apruebe`
  )
  await drawer.getByLabel("Clientes").fill(CUSTOMER)
  await drawer.getByLabel(new RegExp(CUSTOMER)).check()
  await drawer.getByRole("button", { name: "Revisar" }).click()
  const summary = drawer.getByRole("region", { name: "Resumen del envío" })
  await expect(summary).toContainText("a 1 persona")
  await expect(summary).toContainText("Telegram, desde @e2e_padel_bot: 1")
  await drawer.getByRole("button", { name: "Enviar a 1 persona" }).click()
  await expect(page.getByText("Envío en curso")).toBeVisible()

  const promo = (await messagesTo(request, CHAT_ID)).find((m) =>
    m.body.includes(`promo ${run}`)
  )
  expect(promo?.body).toBe(`Hola ${CUSTOMER}, promo ${run}.`)
  expect(promo?.metadata).toMatchObject({
    purpose: "broadcast",
    channel: "telegram",
    chatId: CHAT_ID,
  })
})

test("their log shows the Telegram messages", async ({ page }) => {
  await page.goto("/customers")
  await waitForHydration(page)
  await page.getByPlaceholder(/Buscar/).fill(CUSTOMER)
  await openRowMenu(page, page.getByRole("row", { name: new RegExp(CUSTOMER) }))
  await page.getByRole("menuitem", { name: "Comunicaciones" }).click()
  const log = page.getByRole("dialog")
  const promo = log
    .getByRole("listitem")
    .filter({ hasText: `Hola ${CUSTOMER}, promo ${run}.` })
  await expect(promo).toBeVisible()
  await expect(promo.getByText("Telegram", { exact: true })).toBeVisible()
  await expect(log.getByText("Bot de Telegram").first()).toBeVisible()
})

test("a chat that blocks the bot is unlinked", async ({ page, request }) => {
  await postEvent(request, "message.status", {
    messageId: `out-${run}`,
    status: "failed",
    error: "Forbidden: bot was blocked by the user",
    metadata: { channel: "telegram", chatId: CHAT_ID },
  })
  const dialog = await openTelegram(page)
  await expect(dialog.getByText("Todavía no vinculó Telegram.")).toBeVisible()
})
