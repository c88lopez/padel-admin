import { createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { ApiError } from "@/lib/api-auth"
import { applyTemplateStatus } from "@/lib/message-templates.server"
import { logger } from "@/lib/logger.server"
import { TEMPLATE_CATEGORIES } from "@/lib/message-templates"
import {
  handleTelegramMessage,
  receivedTelegramMessage,
  unlinkBlockedChat,
} from "@/lib/telegram.server"

// The events the communications service posts to /api/communications/events
// (src/events/ in its repo). Each is signed over "<timestamp>.<body>" with the
// secret both sides read from the communications-keys Secret, and the
// timestamp must be within 5 minutes, so a captured request can't be replayed
// later. The service redelivers until it gets a 2xx, so handling must be
// idempotent: an event id repeats across redeliveries.

export const TIMESTAMP_HEADER = "x-communications-timestamp"
export const SIGNATURE_HEADER = "x-communications-signature"
export const TOLERANCE_SECONDS = 300

export function eventSignature(
  secret: string,
  timestamp: number,
  body: string
): string {
  return (
    "sha256=" +
    createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")
  )
}

/** True when the body was signed with the secret, within the tolerance. */
export function verifyEventSignature(
  secret: string,
  body: string,
  timestamp: string | null,
  header: string | null,
  now = Date.now()
): boolean {
  const seconds = Number(timestamp)
  if (!timestamp || !Number.isInteger(seconds) || !header) return false
  if (Math.abs(now / 1000 - seconds) > TOLERANCE_SECONDS) return false
  const expected = Buffer.from(eventSignature(secret, seconds, body))
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const envelope = {
  id: z.string().min(1),
  tenantId: z.string().min(1),
  occurredAt: z.iso.datetime().transform((v) => new Date(v)),
}

export const serviceEvent = z.discriminatedUnion("type", [
  z.object({
    ...envelope,
    type: z.literal("template.status"),
    data: z.object({
      templateId: z.string().min(1),
      status: z.enum(["pending", "approved", "rejected", "paused", "disabled"]),
      category: z.enum(TEMPLATE_CATEGORIES),
      rejectionReason: z.string().nullable(),
    }),
  }),
  // Telegram's are the bot's (linking and consent, telegram.server.ts); the
  // rest waits for the inbox and reservation confirmations, acknowledged
  // until then. Statuses stay in the service, which the log reads, except a
  // Telegram delivery refused for good, which unlinks the chat.
  z.object({
    ...envelope,
    type: z.literal("message.received"),
    data: z.looseObject({ message: z.looseObject({}) }),
  }),
  z.object({
    ...envelope,
    type: z.literal("message.status"),
    data: z.looseObject({
      status: z.string(),
      error: z.string().nullable().optional(),
      metadata: z.looseObject({}).nullable().optional(),
    }),
  }),
])
export type ServiceEvent = z.output<typeof serviceEvent>

/**
 * The chat of a Telegram message that failed because the customer blocked
 * the bot (Telegram's 403, "Forbidden: ..."), from the metadata every
 * Telegram message carries.
 */
export function blockedTelegramChat(data: {
  status: string
  error?: string | null
  metadata?: Record<string, unknown> | null
}): string | null {
  if (data.status !== "failed" || !data.error?.startsWith("Forbidden:"))
    return null
  const { channel, chatId } = data.metadata ?? {}
  return channel === "telegram" && typeof chatId === "string" ? chatId : null
}

/**
 * Acts on one event, inside its organization's scope. Throws an ApiError
 * (409) for a template padel-admin doesn't know yet, so the service delivers
 * the event again: it can arrive before the submission's save.
 */
export async function handleServiceEvent(event: ServiceEvent): Promise<void> {
  if (event.type === "message.received") {
    const telegram = receivedTelegramMessage.safeParse(event.data.message)
    if (telegram.success) await handleTelegramMessage(telegram.data)
    return
  }
  if (event.type === "message.status") {
    const chatId = blockedTelegramChat(event.data)
    if (chatId) await unlinkBlockedChat(chatId)
    return
  }
  const result = await applyTemplateStatus({
    serviceTemplateId: event.data.templateId,
    status: event.data.status,
    category: event.data.category,
    rejectionReason: event.data.rejectionReason,
    at: event.occurredAt,
  })
  if (result === "unknown")
    throw new ApiError(409, "Unknown template; deliver the event again later.")
  if (result === "ignored")
    logger.info(
      { eventId: event.id },
      "template status ignored: edited since or outdated"
    )
}
