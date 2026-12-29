// A stand-in for the communications service (the workspace's communications/
// repo) for the e2e suite: the routes padel-admin calls, kept in memory, plus
// a few /__test routes the specs use to see what it got and to play Meta's
// part. Playwright starts it next to the app (playwright.config.ts). It sends
// no events: specs post signed ones to the app themselves.
import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import type { IncomingMessage, ServerResponse } from "node:http"

const PORT = Number(process.env.PORT ?? 3105)
const API_KEY = process.env.API_KEY ?? ""

interface Template {
  id: string
  tenantId: string
  name: string
  category: string
  body: string
  status: string
  rejectionReason: string | null
  updatedAt: string
}

interface Message {
  id: string
  tenantId: string
  senderId: string
  channel: "whatsapp" | "telegram"
  direction: "in" | "out"
  contactId: string
  contactName: string | null
  kind: "template" | "text"
  body: string
  buttons: unknown[]
  requestContact: string | null
  status: string
  error: null
  metadata: Record<string, unknown>
  idempotencyKey: string
  createdAt: string
}

const senders = new Map<string, Record<string, unknown>>()
const templates = new Map<string, Template>()
const messages: Message[] = []

async function readJson(
  req: IncomingMessage
): Promise<Record<string, unknown>> {
  let text = ""
  for await (const chunk of req) text += String(chunk)
  return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

function send(res: ServerResponse, status: number, body?: unknown) {
  res.writeHead(status, { "content-type": "application/json" })
  res.end(body === undefined ? undefined : JSON.stringify(body))
}

// Renders a template's {{n}} with the message's variables, as the service
// stores it.
function render(body: string, variables: string[]): string {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (_, n: string) => variables[+n - 1] ?? ""
  )
}

const server = createServer((req, res) => {
  void handle(req, res).catch((error: unknown) => {
    send(res, 500, { message: String(error) })
  })
})

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://fake")
  const path = url.pathname
  const method = req.method ?? "GET"

  if (path === "/healthz") return send(res, 200, { status: "ok" })

  // For the specs.
  if (path === "/__test/templates")
    return send(res, 200, [...templates.values()])
  if (path === "/__test/messages") return send(res, 200, messages)
  // A customer's message, as Meta or Telegram would deliver it: the spec
  // then posts the message.received event to the app with it.
  if (path === "/__test/inbound" && method === "POST") {
    const body = await readJson(req)
    const stored: Message = {
      id: randomUUID(),
      tenantId: String(body.tenantId),
      senderId: String(body.senderId),
      channel: body.channel === "telegram" ? "telegram" : "whatsapp",
      direction: "in",
      contactId: String(body.contactId),
      contactName: (body.contactName as string | undefined) ?? null,
      kind: "text",
      body: String(body.body),
      buttons: [],
      requestContact: null,
      status: "received",
      error: null,
      metadata: {},
      idempotencyKey: randomUUID(),
      createdAt: new Date().toISOString(),
    }
    messages.push(stored)
    return send(res, 201, stored)
  }
  const statusRoute = /^\/__test\/templates\/([^/]+)\/status$/.exec(path)
  if (statusRoute && method === "POST") {
    const template = templates.get(statusRoute[1])
    if (!template) return send(res, 404, { message: "template not found" })
    const body = await readJson(req)
    template.status = String(body.status)
    template.rejectionReason = (body.rejectionReason as string | null) ?? null
    return send(res, 200, template)
  }

  if (req.headers.authorization !== `Bearer ${API_KEY}`)
    return send(res, 401, { message: "Unauthorized" })

  const route = /^\/tenants\/([^/]+)\/(.+)$/.exec(path)
  if (!route) return send(res, 404, { message: "not found" })
  const tenantId = decodeURIComponent(route[1])
  const rest = route[2]

  const sender = /^senders\/([^/]+)$/.exec(rest)
  if (sender) {
    const key = `${tenantId}/${sender[1]}`
    if (method === "PUT") {
      const body = await readJson(req)
      // A token starting "bad" is one Telegram refuses.
      if (
        body.channel === "telegram" &&
        String(body.botToken).startsWith("bad")
      )
        return send(res, 400, {
          message: "Telegram refused the token: Unauthorized",
        })
      const created = !senders.has(key)
      const { botToken: _token, ...kept } = body
      senders.set(key, {
        id: sender[1],
        channel: "whatsapp",
        ...kept,
        botUsername: body.channel === "telegram" ? "e2e_padel_bot" : null,
      })
      return send(res, created ? 201 : 200, senders.get(key))
    }
    if (method === "DELETE") {
      senders.delete(key)
      return send(res, 204)
    }
  }

  if (rest === "templates" && method === "POST") {
    const body = await readJson(req)
    const template: Template = {
      id: randomUUID(),
      tenantId,
      name: String(body.name),
      category: String(body.category),
      body: String(body.body),
      status: "pending",
      rejectionReason: null,
      updatedAt: new Date().toISOString(),
    }
    templates.set(template.id, template)
    return send(res, 201, template)
  }
  const template = /^templates\/([^/]+)$/.exec(rest)
  if (template) {
    const found = templates.get(template[1])
    if (!found || found.tenantId !== tenantId)
      return send(res, 404, { message: "template not found" })
    if (method === "GET") return send(res, 200, found)
    if (method === "PUT") {
      const body = await readJson(req)
      found.body = String(body.body)
      found.status = "pending"
      found.rejectionReason = null
      return send(res, 200, found)
    }
    if (method === "DELETE") {
      templates.delete(found.id)
      return send(res, 204)
    }
  }

  const channelOf = (senderId: string) =>
    senders.get(`${tenantId}/${senderId}`)?.channel === "telegram"
      ? ("telegram" as const)
      : ("whatsapp" as const)
  const keep = (
    message: Omit<
      Message,
      | "id"
      | "tenantId"
      | "direction"
      | "contactName"
      | "status"
      | "error"
      | "createdAt"
    >
  ): Message => {
    const existing = messages.find(
      (m) =>
        m.tenantId === tenantId && m.idempotencyKey === message.idempotencyKey
    )
    if (existing) return existing
    const stored: Message = {
      ...message,
      id: randomUUID(),
      tenantId,
      direction: "out",
      contactName: null,
      status: message.channel === "telegram" ? "sent" : "delivered",
      error: null,
      createdAt: new Date().toISOString(),
    }
    messages.push(stored)
    return stored
  }

  if (rest === "messages" && method === "POST") {
    const body = await readJson(req)
    const senderId = String(body.senderId)
    return send(
      res,
      201,
      keep({
        senderId,
        channel: channelOf(senderId),
        contactId: String(body.to),
        kind: "text",
        body: String(body.text),
        buttons: (body.buttons as unknown[] | undefined) ?? [],
        requestContact: (body.requestContact as string | undefined) ?? null,
        metadata: body.metadata as Record<string, unknown>,
        idempotencyKey: String(body.idempotencyKey),
      })
    )
  }

  if (rest === "messages/batch" && method === "POST") {
    const body = await readJson(req)
    const senderId = String(body.senderId)
    const recipients = body.recipients as {
      to: string
      variables?: string[]
      text?: string
      metadata: Record<string, unknown>
      idempotencyKey: string
    }[]
    // Telegram: each recipient's text, no template.
    if (!body.templateId) {
      const sent = recipients.map((r) =>
        keep({
          senderId,
          channel: channelOf(senderId),
          contactId: r.to,
          kind: "text",
          body: String(r.text),
          buttons: [],
          requestContact: null,
          metadata: r.metadata,
          idempotencyKey: r.idempotencyKey,
        })
      )
      return send(res, 200, { messages: sent })
    }
    const found = templates.get(String(body.templateId))
    if (!found || found.status !== "approved")
      return send(res, 409, { message: "the template isn't approved" })
    const sent = recipients.map((r) =>
      keep({
        senderId,
        channel: "whatsapp",
        contactId: r.to,
        kind: "template",
        body: render(found.body, r.variables ?? []),
        buttons: [],
        requestContact: null,
        metadata: r.metadata,
        idempotencyKey: r.idempotencyKey,
      })
    )
    return send(res, 200, { messages: sent })
  }

  const thread = /^conversations\/([^/]+)\/([^/]+)\/messages$/.exec(rest)
  if (thread && method === "GET") {
    const found = messages
      .filter(
        (m) =>
          m.tenantId === tenantId &&
          m.senderId === decodeURIComponent(thread[1]) &&
          m.contactId === decodeURIComponent(thread[2])
      )
      .reverse()
    return send(res, 200, { messages: found, nextCursor: null })
  }

  if (rest === "contacts/daily" && method === "GET") {
    const { from, to, timeZone, direction } = Object.fromEntries(
      url.searchParams
    )
    // en-CA writes a date as YYYY-MM-DD.
    const day = new Intl.DateTimeFormat("en-CA", { timeZone })
    const byDay = new Map<string, Set<string>>()
    const all = new Set<string>()
    for (const m of messages) {
      const date = day.format(new Date(m.createdAt))
      if (m.tenantId !== tenantId || date < from || date > to) continue
      if (direction && m.direction !== direction) continue
      const contact = `${m.channel}:${m.contactId}`
      byDay.set(date, (byDay.get(date) ?? new Set()).add(contact))
      all.add(contact)
    }
    return send(res, 200, {
      total: all.size,
      days: [...byDay].map(([date, who]) => ({ date, count: who.size })),
    })
  }

  if (rest === "messages" && method === "GET") {
    const contacts = url.searchParams.getAll("contact")
    const filters = [...url.searchParams].filter(([k]) =>
      k.startsWith("metadata.")
    )
    const found = messages
      .filter((m) => m.tenantId === tenantId)
      .filter(
        (m) =>
          contacts.length === 0 ||
          contacts.includes(`${m.channel}:${m.contactId}`)
      )
      .filter((m) =>
        filters.every(([k, v]) => m.metadata[k.slice("metadata.".length)] === v)
      )
      .reverse()
    return send(res, 200, { messages: found, nextCursor: null })
  }

  return send(res, 404, { message: "not found" })
}

server.listen(PORT, () => {
  console.log(`fake communications service on :${PORT}`)
})
