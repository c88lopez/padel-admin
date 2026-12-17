import { AppError } from "@/lib/errors"
import { logger } from "@/lib/logger.server"
import type { TemplateCategory } from "@/lib/message-templates"

// The client for the communications service (the workspace's
// `communications/` repo), which owns the WhatsApp connection: padel-admin
// never talks to Meta. Tenants are organizations (their id), senders are
// whatsapp_sender rows (theirs). COMMUNICATIONS_URL is the Service's address
// in the cluster, and a local `make run` of the service in development.

const TIMEOUT_MS = 10_000

/** A request the service answered with a 4xx: the caller decides what it means. */
export class ServiceError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = "ServiceError"
  }
}

export const serviceUnavailable = () =>
  new AppError(
    "errors.communications.unavailable",
    "El servicio de mensajes no responde. Inténtalo más tarde."
  )

export type ServiceTemplateStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "paused"
  | "disabled"

export interface ServiceTemplate {
  id: string
  name: string
  category: TemplateCategory
  status: ServiceTemplateStatus
  rejectionReason: string | null
  updatedAt: string
}

export type ServiceMessageStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "received"

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

export interface ServiceMessage {
  id: string
  senderId: string
  direction: "in" | "out"
  contactPhone: string
  contactName: string | null
  kind: "text" | "template" | "button_reply" | "unsupported"
  body: string
  status: ServiceMessageStatus
  error: string | null
  metadata: JsonValue
  createdAt: string
}

export interface SenderInput {
  phoneNumberId: string
  wabaId: string
  displayPhone: string
  label: string
}

export interface TemplateSubmission {
  wabaId: string
  name: string
  language: string
  category: TemplateCategory
  body: string
  examples: string[]
  buttons: string[]
}

export interface BatchRecipient {
  to: string
  variables: string[]
  buttonPayloads?: string[]
  metadata: Record<string, string>
  idempotencyKey: string
}

function config() {
  const url = process.env.COMMUNICATIONS_URL
  const key = process.env.COMMUNICATIONS_API_KEY
  if (!url || !key) {
    logger.warn("COMMUNICATIONS_URL or COMMUNICATIONS_API_KEY is unset")
    throw serviceUnavailable()
  }
  return { url: url.replace(/\/+$/, ""), key }
}

// The service's error bodies are Nest's: { message: string | string[] }.
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] }
    const message = Array.isArray(body.message)
      ? body.message.join("; ")
      : body.message
    return message ?? res.statusText
  } catch {
    return res.statusText
  }
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown
): Promise<T> {
  const { url, key } = config()
  let res: Response
  try {
    res = await fetch(`${url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    logger.warn({ err, method }, "communications service unreachable")
    throw serviceUnavailable()
  }
  if (res.status >= 500) {
    logger.warn({ status: res.status, method }, "communications service failed")
    throw serviceUnavailable()
  }
  if (!res.ok) throw new ServiceError(res.status, await errorMessage(res))
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

const tenant = (tenantId: string) => `/tenants/${encodeURIComponent(tenantId)}`

export function putSender(
  tenantId: string,
  senderId: string,
  input: SenderInput
): Promise<unknown> {
  return call(
    "PUT",
    `${tenant(tenantId)}/senders/${encodeURIComponent(senderId)}`,
    input
  )
}

export function deleteSender(
  tenantId: string,
  senderId: string
): Promise<void> {
  return call(
    "DELETE",
    `${tenant(tenantId)}/senders/${encodeURIComponent(senderId)}`
  )
}

export function createTemplate(
  tenantId: string,
  input: TemplateSubmission
): Promise<ServiceTemplate> {
  return call("POST", `${tenant(tenantId)}/templates`, input)
}

/** Sends a submitted template's new text to Meta's review again. */
export function editTemplate(
  tenantId: string,
  templateId: string,
  input: Pick<TemplateSubmission, "category" | "body" | "examples" | "buttons">
): Promise<ServiceTemplate> {
  return call(
    "PUT",
    `${tenant(tenantId)}/templates/${encodeURIComponent(templateId)}`,
    input
  )
}

export function getTemplate(
  tenantId: string,
  templateId: string
): Promise<ServiceTemplate> {
  return call(
    "GET",
    `${tenant(tenantId)}/templates/${encodeURIComponent(templateId)}`
  )
}

export function deleteTemplate(
  tenantId: string,
  templateId: string
): Promise<void> {
  return call(
    "DELETE",
    `${tenant(tenantId)}/templates/${encodeURIComponent(templateId)}`
  )
}

/** One template to many recipients; each key makes a retry send nobody twice. */
export function sendBatch(
  tenantId: string,
  input: { senderId: string; templateId: string; recipients: BatchRecipient[] }
): Promise<{ messages: ServiceMessage[] }> {
  return call("POST", `${tenant(tenantId)}/messages/batch`, input)
}

export interface MessagePage {
  messages: ServiceMessage[]
  nextCursor: string | null
}

/** The log, newest first, filtered by phone and by metadata values. */
export function listMessages(
  tenantId: string,
  filter: {
    contactPhone?: string
    metadata?: Record<string, string>
    cursor?: string
    limit?: number
  }
): Promise<MessagePage> {
  const query = new URLSearchParams()
  if (filter.contactPhone) query.set("contactPhone", filter.contactPhone)
  for (const [key, value] of Object.entries(filter.metadata ?? {}))
    query.set(`metadata.${key}`, value)
  if (filter.cursor) query.set("cursor", filter.cursor)
  if (filter.limit) query.set("limit", String(filter.limit))
  return call("GET", `${tenant(tenantId)}/messages?${query.toString()}`)
}
