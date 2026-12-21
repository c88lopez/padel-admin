import { and, count, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { club, conversation, reservation, whatsappSender } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { getClubCommunicationsRecord } from "@/lib/communication-settings.server"
import { messagePreview, resolveConversationClub } from "@/lib/conversations"
import type { Channel } from "@/lib/conversations"
import { organizationScope } from "@/lib/organization-scope.server"
import { getTelegramBot } from "@/lib/telegram.server"

// Files the service's inbound messages in their conversations (the inbox's
// side of message.received events): which club and customer each one is
// with, and what the inbox shows for it.

// How far back a customer's bookings count as "they book in this club".
const BOOKING_LOOKBACK_DAYS = 365

/** The clubs of the organization with the module on, and their settings. */
async function clubsWithCommunications() {
  const clubs = await db
    .select({ id: club.id })
    .from(club)
    .where(
      and(
        eq(club.organizationId, organizationScope()),
        eq(club.status, "active")
      )
    )
  const settings = await Promise.all(
    clubs.map(async ({ id }) => ({
      id,
      settings: await withClubScope(id, () => getClubCommunicationsRecord(id)),
    }))
  )
  return settings.filter((c) => c.settings.enabled)
}

interface SenderClubs {
  // The club whose own number it is.
  senderClubId: string | null
  // Every club the sender writes for.
  candidates: string[]
}

/** The clubs a sender serves, or null when the sender isn't the organization's. */
export async function senderClubs(
  channel: Channel,
  senderId: string
): Promise<SenderClubs | null> {
  if (channel === "telegram") {
    const bot = await getTelegramBot()
    if (bot?.id !== senderId) return null
    const clubs = await clubsWithCommunications()
    return { senderClubId: null, candidates: clubs.map((c) => c.id) }
  }
  const sender = (
    await db
      .select({ clubId: whatsappSender.clubId })
      .from(whatsappSender)
      .where(
        and(
          eq(whatsappSender.id, senderId),
          eq(whatsappSender.organizationId, organizationScope())
        )
      )
  ).at(0)
  if (!sender) return null
  if (sender.clubId)
    return { senderClubId: sender.clubId, candidates: [sender.clubId] }
  const clubs = await clubsWithCommunications()
  return {
    senderClubId: null,
    candidates: clubs
      .filter((c) => c.settings.senderMode === "organization")
      .map((c) => c.id),
  }
}

/** The clubs, among the candidates, where the customers have booked lately. */
async function bookingClubIds(
  customerIds: readonly string[],
  candidates: readonly string[]
): Promise<string[]> {
  if (customerIds.length === 0) return []
  const booked = await Promise.all(
    candidates.map((clubId) =>
      withClubScope(clubId, async () => {
        const [row] = await db
          .select({ n: count() })
          .from(reservation)
          .where(
            and(
              eq(reservation.clubId, clubId),
              inArray(reservation.customerId, [...customerIds]),
              sql`${reservation.date} >= current_date - ${BOOKING_LOOKBACK_DAYS}::int`
            )
          )
        return row.n > 0 ? clubId : null
      })
    )
  )
  return booked.filter((id): id is string => id !== null)
}

export interface InboundMessage {
  // The service's message id.
  id: string
  channel: Channel
  senderId: string
  contactId: string
  contactName: string | null
  body: string
  receivedAt: Date
  // The club of the message it answers, when it answers one of ours.
  replyToClubId: string | null
}

/**
 * Files an inbound message in its conversation: creates it the first time,
 * works out its club and customer, and updates what the inbox shows. A
 * redelivered event finds the message already counted and changes nothing
 * that staff may have changed since (it doesn't flag it again): `isNew` is
 * false. Null when the sender isn't the organization's.
 */
export async function recordInboundMessage(
  message: InboundMessage,
  options: { customerIds: readonly string[]; needsAttention: boolean }
): Promise<{ conversationId: string; isNew: boolean } | null> {
  const clubs = await senderClubs(message.channel, message.senderId)
  if (!clubs) return null
  const booked = await bookingClubIds(options.customerIds, clubs.candidates)
  const key = {
    organizationId: organizationScope(),
    senderId: message.senderId,
    contactId: message.contactId,
  }
  return db.transaction(async (tx) => {
    await tx
      .insert(conversation)
      .values({ ...key, channel: message.channel })
      .onConflictDoNothing()
    const [existing] = await tx
      .select()
      .from(conversation)
      .where(
        and(
          eq(conversation.organizationId, key.organizationId),
          eq(conversation.senderId, key.senderId),
          eq(conversation.contactId, key.contactId)
        )
      )
      .for("update")
    const isNew =
      !existing.lastInboundAt || message.receivedAt > existing.lastInboundAt
    const isLatest =
      !existing.lastMessageAt || message.receivedAt >= existing.lastMessageAt
    const matched = options.customerIds
    const customerId =
      matched.length === 1
        ? matched[0]
        : existing.customerId &&
            (matched.length === 0 || matched.includes(existing.customerId))
          ? existing.customerId
          : null
    await tx
      .update(conversation)
      .set({
        clubId: resolveConversationClub({
          replyToClubId: message.replyToClubId,
          senderClubId: clubs.senderClubId,
          currentClubId: existing.clubId,
          bookingClubIds: booked,
          candidateClubIds: clubs.candidates,
        }),
        customerId,
        ...(message.contactName ? { contactName: message.contactName } : {}),
        ...(isLatest
          ? {
              lastMessageAt: message.receivedAt,
              lastMessageText: messagePreview(message.body),
              lastMessageDirection: "in" as const,
            }
          : {}),
        ...(isNew
          ? {
              lastInboundAt: message.receivedAt,
              ...(options.needsAttention ? { needsAttention: true } : {}),
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(conversation.id, existing.id))
    return { conversationId: existing.id, isNew }
  })
}
