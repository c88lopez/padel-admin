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
  direction: "out"
  contactPhone: string
  contactName: null
  kind: "template"
  body: string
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
      const created = !senders.has(key)
      senders.set(key, { id: sender[1], ...(await readJson(req)) })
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

  if (rest === "messages/batch" && method === "POST") {
    const body = await readJson(req)
    const found = templates.get(String(body.templateId))
    if (!found || found.status !== "approved")
      return send(res, 409, { message: "the template isn't approved" })
    const recipients = body.recipients as {
      to: string
      variables: string[]
      metadata: Record<string, unknown>
      idempotencyKey: string
    }[]
    const sent = recipients.map((r) => {
      const existing = messages.find(
        (m) => m.tenantId === tenantId && m.idempotencyKey === r.idempotencyKey
      )
      if (existing) return existing
      const message: Message = {
        id: randomUUID(),
        tenantId,
        senderId: String(body.senderId),
        direction: "out",
        contactPhone: r.to,
        contactName: null,
        kind: "template",
        body: render(found.body, r.variables),
        status: "delivered",
        error: null,
        metadata: r.metadata,
        idempotencyKey: r.idempotencyKey,
        createdAt: new Date().toISOString(),
      }
      messages.push(message)
      return message
    })
    return send(res, 200, { messages: sent })
  }

  if (rest === "messages" && method === "GET") {
    const phone = url.searchParams.get("contactPhone")
    const filters = [...url.searchParams].filter(([k]) =>
      k.startsWith("metadata.")
    )
    const found = messages
      .filter((m) => m.tenantId === tenantId)
      .filter((m) => !phone || m.contactPhone === phone)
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
