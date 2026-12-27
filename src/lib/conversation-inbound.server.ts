import { and, count, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { conversation, reservation } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { messagePreview, resolveConversationClub } from "@/lib/conversations"
import type { Channel } from "@/lib/conversations"
import { listActiveClubs } from "@/lib/organization-clubs.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { getTelegramBot } from "@/lib/telegram.server"
import { listSenderRecords } from "@/lib/whatsapp-senders.server"

// Files the service's inbound messages in their conversations (the inbox's
// side of message.received events): which club and customer each one is
// with, and what the inbox shows for it.

// How far back a customer's bookings count as "they book in this club".
const BOOKING_LOOKBACK_DAYS = 365

/**
 * One of the organization's senders, with the club whose own number it is
 * (none for its bot or a number for every club). Null when it isn't one.
 */
export async function ownSender(
  channel: Channel,
  senderId: string
): Promise<{ clubId: string | null } | null> {
  if (channel === "telegram")
    return (await getTelegramBot())?.id === senderId ? { clubId: null } : null
  const own = (await listSenderRecords()).find((s) => s.id === senderId)
  return own ? { clubId: own.clubId } : null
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
  const sender = await ownSender(message.channel, message.senderId)
  if (!sender) return null
  const clubIds = (await listActiveClubs()).map((c) => c.id)
  const booked = await bookingClubIds(options.customerIds, clubIds)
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
          currentClubId: existing.clubId,
          senderClubId: sender.clubId,
          bookingClubIds: booked,
          candidateClubIds: clubIds,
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
