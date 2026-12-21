/**
 * The inbox's rules (Comunicaciones → Conversaciones): which club a
 * conversation is about, whether a WhatsApp reply can still be free text,
 * and what the keywords answer. Pure, so client and server share them. See
 * "Conversations" and "Shared number: which club?" in the workspace's
 * communications.plan.md.
 */
import type { OptKeyword } from "@/lib/opt-keywords"

export const CHANNELS = ["whatsapp", "telegram"] as const
export type Channel = (typeof CHANNELS)[number]

export const DIRECTIONS = ["in", "out"] as const
export type Direction = (typeof DIRECTIONS)[number]

// The longest message staff can type in the inbox: WhatsApp's text limit.
export const REPLY_MAX_LENGTH = 4096

export interface ClubClues {
  // The club of the message a reply answers (its metadata.clubId).
  replyToClubId: string | null
  // The club whose own number received it, when it isn't the shared one.
  senderClubId: string | null
  // The club the conversation is about so far: the last one to write.
  currentClubId: string | null
  // The clubs where the conversation's customers have bookings.
  bookingClubIds: readonly string[]
  // The clubs that use the number or bot and have the module on.
  candidateClubIds: readonly string[]
}

/**
 * The club an inbound message belongs to, or null when it can't be told
 * yet: the conversation then shows in every club that uses the number. In
 * order: the club of the message being answered, the club's own number,
 * the conversation's club, the one club the customer books in, the only
 * club using the number.
 */
export function resolveConversationClub(clues: ClubClues): string | null {
  const candidates = new Set(clues.candidateClubIds)
  if (clues.replyToClubId && candidates.has(clues.replyToClubId))
    return clues.replyToClubId
  if (clues.senderClubId) return clues.senderClubId
  if (clues.currentClubId && candidates.has(clues.currentClubId))
    return clues.currentClubId
  const booked = [...new Set(clues.bookingClubIds)].filter((id) =>
    candidates.has(id)
  )
  if (booked.length === 1) return booked[0]
  if (candidates.size === 1) return [...candidates][0]
  return null
}

const WINDOW_MS = 24 * 60 * 60 * 1000

export interface ReplyWindow {
  open: boolean
  // When a WhatsApp window closes; null on Telegram or when it's closed.
  expiresAt: Date | null
}

/**
 * Whether staff can write free text: always on Telegram; on WhatsApp only
 * within 24 hours of the customer's last message, after which only an
 * approved template can be sent.
 */
export function replyWindow(
  channel: Channel,
  lastInboundAt: Date | null,
  now = new Date()
): ReplyWindow {
  if (channel === "telegram") return { open: true, expiresAt: null }
  if (!lastInboundAt) return { open: false, expiresAt: null }
  const expiresAt = new Date(lastInboundAt.getTime() + WINDOW_MS)
  return expiresAt > now
    ? { open: true, expiresAt }
    : { open: false, expiresAt: null }
}

/** The fixed answer to BAJA / ALTA on WhatsApp. */
export function optKeywordReply(
  keyword: OptKeyword,
  organization: string
): string {
  return keyword === "opt_out"
    ? `Listo, ${organization} no te va a enviar más mensajes por WhatsApp. Escribí ALTA si querés volver a recibirlos.`
    : `¡Listo! Vas a recibir los mensajes y promociones de ${organization}. Para dejar de recibirlos, escribí BAJA.`
}

// How the inbox previews a message: one line, at most this long.
const PREVIEW_LENGTH = 140

export function messagePreview(body: string): string {
  const line = body.replace(/\s+/g, " ").trim()
  return line.length > PREVIEW_LENGTH
    ? `${line.slice(0, PREVIEW_LENGTH - 1)}…`
    : line
}

/**
 * What a message sent into a conversation carries, for the customer log: who
 * sent it and why, the club and customer, and the chat on Telegram.
 */
export function conversationMetadata(
  row: { channel: Channel; contactId: string; customerId: string | null },
  purpose: "staff" | "assistant",
  clubId: string | null
): Record<string, string> {
  return {
    purpose,
    ...(clubId ? { clubId } : {}),
    ...(row.customerId ? { customerId: row.customerId } : {}),
    ...(row.channel === "telegram"
      ? { channel: "telegram", chatId: row.contactId }
      : {}),
  }
}

/** How the inbox and the notifications name a conversation's contact. */
export function conversationName(c: {
  channel: Channel
  contactId: string
  contactName: string
  customerName: string | null
}): string {
  return c.customerName ?? (c.contactName || contactLabel(c))
}

export function contactLabel(c: { channel: Channel; contactId: string }) {
  return c.channel === "whatsapp" ? `+${c.contactId}` : "Chat de Telegram"
}
