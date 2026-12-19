import { and, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  club,
  conversation,
  customer,
  reservation,
  whatsappContact,
  whatsappSender,
} from "@/db/schema"
import type { Conversation } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { broadcastValues } from "@/lib/campaign-recipients"
import { getClubCommunicationsRecord } from "@/lib/communication-settings.server"
import { resolveSender } from "@/lib/communications"
import * as service from "@/lib/communications-service.server"
import {
  messagePreview,
  replyWindow,
  resolveConversationClub,
} from "@/lib/conversations"
import type { Channel, Direction, ReplyWindow } from "@/lib/conversations"
import { requireOrganizationCustomer } from "@/lib/customers.server"
import { AppError } from "@/lib/errors"
import {
  assertClubValues,
  loadBroadcastClub,
} from "@/lib/message-campaigns.server"
import { isSendable, toMetaBody } from "@/lib/message-templates"
import { requireOrganizationTemplate } from "@/lib/message-templates.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { chatRows, getTelegramBot, linkChat } from "@/lib/telegram.server"
import { customersWithPhone } from "@/lib/whatsapp-contacts.server"
import { getClubSenders } from "@/lib/whatsapp-senders.server"

// The inbox (Comunicaciones → Conversaciones), no auth: one row per chat
// between a customer and one of the organization's senders, kept up to date
// by the service's events, and what staff do with it. The messages
// themselves are read from the service. See "Conversations" in the
// workspace's communications.plan.md.

const fail = (code: string, message: string) =>
  new AppError(`errors.conversation.${code}`, message)

// How far back a customer's bookings count as "they book in this club".
const BOOKING_LOOKBACK_DAYS = 365

const inOrganization = () =>
  eq(conversation.organizationId, organizationScope())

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
async function senderClubs(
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
 * that staff may have changed since (it doesn't flag it again).
 */
export async function recordInboundMessage(
  message: InboundMessage,
  options: { customerIds: readonly string[]; needsAttention: boolean }
): Promise<void> {
  const clubs = await senderClubs(message.channel, message.senderId)
  if (!clubs) return
  const booked = await bookingClubIds(options.customerIds, clubs.candidates)
  const key = {
    organizationId: organizationScope(),
    senderId: message.senderId,
    contactId: message.contactId,
  }
  await db.transaction(async (tx) => {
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
  })
}

// --- The inbox ---

export interface ConversationListItem {
  id: string
  channel: Channel
  contactId: string
  contactName: string
  customerId: string | null
  customerName: string | null
  // Null while the conversation shows in every club using the sender.
  clubId: string | null
  needsAttention: boolean
  takenOver: boolean
  lastMessageAt: Date | null
  lastMessageText: string
  lastMessageDirection: Direction | null
  window: ReplyWindow
}

/** The senders a club writes from: its WhatsApp number and the bot. */
async function clubSenderIds(clubId: string): Promise<string[]> {
  const settings = await getClubCommunicationsRecord(clubId)
  const sender = resolveSender(
    settings.senderMode,
    await getClubSenders(clubId)
  )
  const bot = await getTelegramBot()
  return [sender?.id, bot?.id].filter((id): id is string => Boolean(id))
}

// A club sees its conversations, and those on its senders whose club isn't
// known yet. conversation isn't club-scoped (a shared number spans clubs), so
// this filter is the club scoping.
function visibleIn(clubId: string, senderIds: string[]) {
  const unassigned =
    senderIds.length > 0
      ? and(
          isNull(conversation.clubId),
          inArray(conversation.senderId, senderIds)
        )
      : undefined
  return and(
    inOrganization(),
    unassigned
      ? or(eq(conversation.clubId, clubId), unassigned)
      : eq(conversation.clubId, clubId)
  )
}

const listColumns = {
  id: conversation.id,
  channel: conversation.channel,
  contactId: conversation.contactId,
  contactName: conversation.contactName,
  customerId: conversation.customerId,
  customerName: customer.fullName,
  clubId: conversation.clubId,
  needsAttention: conversation.needsAttention,
  takenOverAt: conversation.takenOverAt,
  lastMessageAt: conversation.lastMessageAt,
  lastMessageText: conversation.lastMessageText,
  lastMessageDirection: conversation.lastMessageDirection,
  lastInboundAt: conversation.lastInboundAt,
}

const selectList = () =>
  db
    .select(listColumns)
    .from(conversation)
    .leftJoin(customer, eq(customer.id, conversation.customerId))

type ListRow = Awaited<ReturnType<typeof selectList>>[number]

function toListItem(row: ListRow, now: Date): ConversationListItem {
  const { takenOverAt, lastInboundAt, ...rest } = row
  return {
    ...rest,
    takenOver: takenOverAt !== null,
    window: replyWindow(row.channel, lastInboundAt, now),
  }
}

// The inbox shows this many conversations, the ones needing attention first.
const INBOX_SIZE = 200

export async function listConversationRecords(
  clubId: string
): Promise<ConversationListItem[]> {
  const rows = await selectList()
    .where(
      and(
        visibleIn(clubId, await clubSenderIds(clubId)),
        sql`${conversation.lastMessageAt} IS NOT NULL`
      )
    )
    .orderBy(
      desc(conversation.needsAttention),
      desc(conversation.lastMessageAt)
    )
    .limit(INBOX_SIZE)
  const now = new Date()
  return rows.map((row) => toListItem(row, now))
}

async function requireClubConversation(
  clubId: string,
  id: string
): Promise<Conversation> {
  const row = (
    await db
      .select()
      .from(conversation)
      .where(
        and(
          eq(conversation.id, id),
          visibleIn(clubId, await clubSenderIds(clubId))
        )
      )
  ).at(0)
  if (!row) throw fail("notFound", "Esa conversación ya no está.")
  return row
}

export interface ConversationDetail extends ConversationListItem {
  // With no customer linked: the customers who could be this person (the
  // phone's, or those linked to the chat), to pick from.
  candidates: { id: string; fullName: string }[]
  // Oldest first, as the thread shows them.
  messages: service.ServiceMessage[]
  // For older messages.
  nextCursor: string | null
}

async function candidateCustomers(
  row: Conversation
): Promise<{ id: string; fullName: string }[]> {
  if (row.channel === "telegram") {
    const bot = await getTelegramBot()
    if (!bot) return []
    const linked = await chatRows(bot.id, row.contactId)
    return linked.map((l) => ({ id: l.customerId, fullName: l.fullName }))
  }
  const matched = await customersWithPhone(row.contactId)
  return matched.map(({ id, fullName }) => ({ id, fullName }))
}

// Messages read per page of the thread.
const THREAD_PAGE = 50

export async function getConversationRecord(
  clubId: string,
  id: string,
  cursor?: string
): Promise<ConversationDetail> {
  let row = await requireClubConversation(clubId, id)
  // A customer created for this phone since (Crear cliente) is who it is.
  if (!row.customerId && row.channel === "whatsapp") {
    const matched = await customersWithPhone(row.contactId)
    if (matched.length === 1) {
      await db
        .update(conversation)
        .set({ customerId: matched[0].id, updatedAt: new Date() })
        .where(eq(conversation.id, row.id))
      row = { ...row, customerId: matched[0].id }
    }
  }
  const [item] = await selectList().where(eq(conversation.id, row.id))
  const page = await service.listConversationMessages(
    organizationScope(),
    row.senderId,
    row.contactId,
    { cursor, limit: THREAD_PAGE }
  )
  return {
    ...toListItem(item, new Date()),
    candidates: row.customerId ? [] : await candidateCustomers(row),
    messages: [...page.messages].reverse(),
    nextCursor: page.nextCursor,
  }
}

function staffMetadata(row: Conversation, clubId: string) {
  return {
    purpose: "staff",
    clubId,
    ...(row.customerId ? { customerId: row.customerId } : {}),
    ...(row.channel === "telegram"
      ? { channel: "telegram", chatId: row.contactId }
      : {}),
  }
}

// What a staff message changes: the club writing becomes the conversation's,
// it's taken over (the assistant stays out) and nobody needs to look at it.
async function recordStaffMessage(
  row: Conversation,
  clubId: string,
  userId: string,
  text: string
): Promise<void> {
  const now = new Date()
  await db
    .update(conversation)
    .set({
      clubId,
      needsAttention: false,
      takenOverAt: row.takenOverAt ?? now,
      takenOverByUserId: row.takenOverAt ? row.takenOverByUserId : userId,
      lastMessageAt: now,
      lastMessageText: messagePreview(text),
      lastMessageDirection: "out",
      updatedAt: now,
    })
    .where(eq(conversation.id, row.id))
}

/**
 * Staff's free-text reply: any time on Telegram, within 24 hours of the
 * customer's last message on WhatsApp. The key comes from the browser, once
 * per message typed, so a retry doesn't send it twice.
 */
export async function sendConversationReply(
  clubId: string,
  userId: string,
  id: string,
  input: { text: string; key: string }
): Promise<void> {
  const row = await requireClubConversation(clubId, id)
  if (!replyWindow(row.channel, row.lastInboundAt).open)
    throw fail(
      "windowClosed",
      "Pasaron 24 horas desde su último mensaje: por WhatsApp solo se le puede escribir con una plantilla aprobada."
    )
  try {
    await service.sendMessage(organizationScope(), {
      senderId: row.senderId,
      to: row.contactId,
      text: input.text,
      metadata: staffMetadata(row, clubId),
      idempotencyKey: `staff:${input.key}`,
    })
  } catch (error) {
    if (error instanceof service.ServiceError)
      throw fail(
        "refused",
        `El servicio de mensajes rechazó la respuesta: ${error.message}`
      )
    throw error
  }
  await recordStaffMessage(row, clubId, userId, input.text)
}

async function optedOut(contactId: string): Promise<boolean> {
  const rows = await db
    .select({ consent: whatsappContact.consent })
    .from(whatsappContact)
    .where(
      and(
        eq(whatsappContact.organizationId, organizationScope()),
        eq(whatsappContact.phoneKey, contactId)
      )
    )
  return rows.at(0)?.consent === "opted_out"
}

/**
 * An approved broadcast template to one WhatsApp conversation, for when the
 * 24-hour window is closed.
 */
export async function sendConversationTemplate(
  clubId: string,
  userId: string,
  id: string,
  input: { templateId: string; key: string }
): Promise<void> {
  const row = await requireClubConversation(clubId, id)
  if (row.channel !== "whatsapp")
    throw fail("notWhatsapp", "Por Telegram se puede escribir texto libre.")
  const template = await requireOrganizationTemplate(input.templateId)
  if (
    template.purpose !== "broadcast" ||
    !isSendable(template.status) ||
    !template.serviceTemplateId
  )
    throw fail(
      "templateNotApproved",
      "Elegí una plantilla de envío aprobada por WhatsApp."
    )
  if (await optedOut(row.contactId))
    throw fail("optedOut", "Ese teléfono se dio de baja de los mensajes.")
  const clubValues = await loadBroadcastClub(clubId)
  const { variables } = toMetaBody(template.body)
  assertClubValues(variables, clubValues)
  const name =
    (row.customerId
      ? (await requireOrganizationCustomer(row.customerId)).fullName
      : row.contactName) || "cliente"
  const values = broadcastValues(clubValues, name)
  try {
    await service.sendBatch(organizationScope(), {
      senderId: row.senderId,
      templateId: template.serviceTemplateId,
      recipients: [
        {
          to: row.contactId,
          variables: variables.map((v) => values[v] ?? ""),
          metadata: staffMetadata(row, clubId),
          idempotencyKey: `staff-template:${input.key}`,
        },
      ],
    })
  } catch (error) {
    if (error instanceof service.ServiceError)
      throw fail(
        "refused",
        `El servicio de mensajes rechazó la plantilla: ${error.message}`
      )
    throw error
  }
  await recordStaffMessage(row, clubId, userId, template.body)
}

/** Takes the conversation (the assistant stays out) or hands it back. */
export async function setConversationTakenOver(
  clubId: string,
  userId: string,
  id: string,
  takenOver: boolean
): Promise<void> {
  const row = await requireClubConversation(clubId, id)
  await db
    .update(conversation)
    .set(
      takenOver
        ? {
            takenOverAt: row.takenOverAt ?? new Date(),
            takenOverByUserId: row.takenOverAt ? row.takenOverByUserId : userId,
            updatedAt: new Date(),
          }
        : {
            takenOverAt: null,
            takenOverByUserId: null,
            needsAttention: false,
            updatedAt: new Date(),
          }
    )
    .where(eq(conversation.id, row.id))
}

/** Clears the flag once someone dealt with it, without answering here. */
export async function markConversationHandled(
  clubId: string,
  id: string
): Promise<void> {
  const row = await requireClubConversation(clubId, id)
  await db
    .update(conversation)
    .set({ needsAttention: false, updatedAt: new Date() })
    .where(eq(conversation.id, row.id))
}

/**
 * Says who the conversation is with. On Telegram it also links the chat to
 * the customer, so their messages go there from now on.
 */
export async function linkConversationCustomer(
  clubId: string,
  id: string,
  customerId: string
): Promise<void> {
  const row = await requireClubConversation(clubId, id)
  await requireOrganizationCustomer(customerId)
  if (row.channel === "telegram") {
    const bot = await getTelegramBot()
    if (bot?.id === row.senderId)
      await linkChat(bot.id, row.contactId, [customerId])
  }
  await db
    .update(conversation)
    .set({ customerId, updatedAt: new Date() })
    .where(eq(conversation.id, row.id))
}
