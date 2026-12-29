import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  club,
  conversation,
  customer,
  whatsappContact,
  whatsappSender,
} from "@/db/schema"
import type { Conversation } from "@/db/schema"
import { latestConsent } from "@/lib/communications"
import type { WhatsappConsent } from "@/lib/communications"
import * as service from "@/lib/communications-service.server"
import { conversationName, replyWindow } from "@/lib/conversations"
import type { Channel, Direction, ReplyWindow } from "@/lib/conversations"
import { requireOrganizationCustomer } from "@/lib/customers.server"
import { AppError } from "@/lib/errors"
import { logger } from "@/lib/logger.server"
import { organizationTimeZone } from "@/lib/organization-clubs.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { contactsPerDay, weekDays } from "@/lib/stats"
import { chatRows, getTelegramBot, linkChat } from "@/lib/telegram.server"
import { todayInZone } from "@/lib/tz"
import { customersWithPhone } from "@/lib/whatsapp-contacts.server"

// The inbox (Comunicaciones → Conversaciones), no auth: one row per chat
// between a customer and one of the organization's senders, and what staff do
// with them. Inbound messages are filed by
// conversation-inbound.server.ts and staff messages sent by
// conversation-replies.server.ts; the messages themselves are read from the
// service. See "Conversations" in the workspace's communications.plan.md.

export const conversationError = (code: string, message: string) =>
  new AppError(`errors.conversation.${code}`, message)

const inOrganization = () =>
  eq(conversation.organizationId, organizationScope())

export interface ConversationListItem {
  id: string
  channel: Channel
  contactId: string
  contactName: string
  customerId: string | null
  customerName: string | null
  // The club it's about, or null while that isn't known.
  clubId: string | null
  clubName: string | null
  // The WhatsApp number they wrote to, when the organization has several.
  senderPhone: string | null
  needsAttention: boolean
  takenOver: boolean
  lastMessageAt: Date | null
  lastMessageText: string
  lastMessageDirection: Direction | null
  window: ReplyWindow
}

const listColumns = {
  id: conversation.id,
  channel: conversation.channel,
  contactId: conversation.contactId,
  contactName: conversation.contactName,
  customerId: conversation.customerId,
  customerName: customer.fullName,
  clubId: conversation.clubId,
  clubName: club.name,
  senderPhone: sql<
    string | null
  >`CASE WHEN (SELECT count(*) FROM ${whatsappSender} s WHERE s.organization_id = ${conversation.organizationId}) > 1 THEN ${whatsappSender.displayPhone} END`,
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
    .leftJoin(club, eq(club.id, conversation.clubId))
    .leftJoin(whatsappSender, eq(whatsappSender.id, conversation.senderId))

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

export async function listConversationRecords(): Promise<
  ConversationListItem[]
> {
  const rows = await selectList()
    .where(and(inOrganization(), isNotNull(conversation.lastMessageAt)))
    .orderBy(
      desc(conversation.needsAttention),
      desc(conversation.lastMessageAt)
    )
    .limit(INBOX_SIZE)
  const now = new Date()
  return rows.map((row) => toListItem(row, now))
}

export interface AttentionItem {
  id: string
  name: string
  lastMessageAt: Date | null
  lastMessageText: string
}

export interface ConversationAttention {
  count: number
  // The most recent ones, for the notifications menu.
  latest: AttentionItem[]
}

// The notifications menu lists this many; the count covers them all.
const ATTENTION_LATEST = 5

/** The conversations that need staff: a hand-off, a flag. */
export async function conversationAttentionRecord(): Promise<ConversationAttention> {
  const where = and(inOrganization(), eq(conversation.needsAttention, true))
  const [rows, [total]] = await Promise.all([
    selectList()
      .where(where)
      .orderBy(desc(conversation.lastMessageAt))
      .limit(ATTENTION_LATEST),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(conversation)
      .where(where),
  ])
  return {
    count: total.count,
    latest: rows.map((row) => ({
      id: row.id,
      name: conversationName(row),
      lastMessageAt: row.lastMessageAt,
      lastMessageText: row.lastMessageText,
    })),
  }
}

export interface ContactsThisWeek {
  // Different people: one who wrote on two days counts once here, and on
  // both days below.
  total: number
  // Monday to Sunday.
  byDay: { day: string; contacts: number }[]
}

/**
 * How many people wrote this week, by the organization's calendar, or null
 * when the service can't say: the dashboard shows the rest without it.
 */
export async function contactsThisWeekRecord(
  now = new Date()
): Promise<ContactsThisWeek | null> {
  const timeZone = await organizationTimeZone()
  // Without a zone the string is read as local time, as weekDays formats it.
  const days = weekDays(new Date(`${todayInZone(timeZone, now)}T12:00:00`))
  try {
    const counts = await service.countContactsByDay(organizationScope(), {
      from: days[0].date,
      to: days[6].date,
      timeZone,
    })
    return { total: counts.total, byDay: contactsPerDay(counts.days, days) }
  } catch (err) {
    logger.warn({ err }, "couldn't count the week's contacts")
    return null
  }
}

export async function requireConversation(id: string): Promise<Conversation> {
  const row = (
    await db
      .select()
      .from(conversation)
      .where(and(eq(conversation.id, id), inOrganization()))
  ).at(0)
  if (!row) throw conversationError("notFound", "Esa conversación ya no está.")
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
  // The phone's, on WhatsApp: which templates it can get.
  consent: WhatsappConsent | null
}

// Consent is kept under the number a reply comes from (BAJA, ALTA) and under
// the digits typed on each customer with that number (the customer drawer),
// which may lack the country code.
export async function phoneConsent(
  contactId: string
): Promise<WhatsappConsent> {
  const keys = new Set([
    contactId,
    ...(await customersWithPhone(contactId)).flatMap((c) =>
      c.phoneKey ? [c.phoneKey] : []
    ),
  ])
  return latestConsent(
    await db
      .select({
        consent: whatsappContact.consent,
        consentChangedAt: whatsappContact.consentChangedAt,
      })
      .from(whatsappContact)
      .where(
        and(
          eq(whatsappContact.organizationId, organizationScope()),
          inArray(whatsappContact.phoneKey, [...keys])
        )
      )
  )
}

export async function candidateCustomers(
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
  id: string,
  cursor?: string
): Promise<ConversationDetail> {
  let row = await requireConversation(id)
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
    consent:
      row.channel === "whatsapp" ? await phoneConsent(row.contactId) : null,
  }
}
/**
 * Takes the conversation (the assistant stays out) or hands it back. Returns
 * the conversation as it was. Handing back clears the flag, unless the
 * customer wrote last: the assistant is to answer that, and only a sent
 * answer clears it.
 */
export async function setConversationTakenOver(
  userId: string,
  id: string,
  takenOver: boolean
): Promise<Conversation> {
  const row = await requireConversation(id)
  await db
    .update(conversation)
    .set({
      // What the customer says next is to staff, or about what staff said.
      // On handing back too: an offer can be on its way when staff take over.
      botOffer: null,
      ...(takenOver
        ? {
            takenOverAt: row.takenOverAt ?? new Date(),
            takenOverByUserId: row.takenOverAt ? row.takenOverByUserId : userId,
            updatedAt: new Date(),
          }
        : {
            takenOverAt: null,
            takenOverByUserId: null,
            needsAttention:
              row.lastMessageDirection === "in" && row.needsAttention,
            updatedAt: new Date(),
          }),
    })
    .where(eq(conversation.id, row.id))
  return row
}

/** Clears the flag once someone dealt with it, without answering here. */
export async function markConversationHandled(id: string): Promise<void> {
  const row = await requireConversation(id)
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
  id: string,
  customerId: string
): Promise<void> {
  const row = await requireConversation(id)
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
