import { gateway, generateText, isStepCount } from "ai"
import type { LanguageModel } from "ai"
import { and, eq, isNull, ne, or } from "drizzle-orm"
import { db } from "@/db"
import { conversation } from "@/db/schema"
import type { Conversation } from "@/db/schema"
import { withClubScope, withOrganizationScope } from "@/db/tenant"
import {
  BOT_MAX_OUTPUT_TOKENS,
  BOT_PROVIDER_OPTIONS,
  BOT_MAX_STEPS,
  BOT_TIMEOUT_MS,
  BOT_CONTEXT_MESSAGES,
  HANDOFF_REPLY,
  answersLate,
  assistantAnswers,
  assistantInstructions,
  isRefusal,
  modelThread,
  promisesStaff,
} from "@/lib/assistant"
import type { AssistantClub } from "@/lib/assistant"
import { buildCustomerTools } from "@/lib/ai/customer-tools.server"
import type { AssistantBooking, HandOff } from "@/lib/ai/customer-tools.server"
import {
  bookedText,
  offerText,
  untoldBookingText,
} from "@/lib/assistant-booking"
import { ownSender } from "@/lib/conversation-inbound.server"
import {
  addBotTokens,
  claimConversationReply,
  claimDailyReply,
} from "@/lib/bot-usage.server"
import {
  getClubFaqRecord,
  getOrganizationCommunicationsRecord,
} from "@/lib/communication-settings.server"
import * as service from "@/lib/communications-service.server"
import {
  conversationMetadata,
  messagePreview,
  replyWindow,
} from "@/lib/conversations"
import { candidateCustomers } from "@/lib/conversations.server"
import { requireOrganizationCustomer } from "@/lib/customers.server"
import { logger } from "@/lib/logger.server"
import { loadBroadcastClub } from "@/lib/message-campaigns.server"
import { recordBotReply } from "@/lib/metrics.server"
import {
  listActiveClubs,
  organizationTimeZone,
} from "@/lib/organization-clubs.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { getOrganizationRecord } from "@/lib/organizations.server"
import { weekdayLabel } from "@/lib/reservation-settings"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { nowInZone } from "@/lib/tz"

// The customer assistant (step 5b of communications.plan.md): answers an
// inbound message in its conversation, from the club's details, its FAQ and
// read-only tools (free times in every club of the organization), or hands it
// to staff. The message is flagged for staff when
// it arrives; only a sent answer clears that, so a failure anywhere leaves it
// in front of them. Doesn't move or delete bookings: it can save that the
// customer confirms one, or can't come, which staff then see. It makes new
// ones only when the organization lets it (assistant-booking.server.ts).

// `||` so an empty value falls back. Not the staff assistant's gpt-5-nano:
// replaying a booking request, nano promised to pass it to the club without
// calling handOff in 2 of 3 runs, so staff were never told; gpt-5-mini called
// it every time.
const MODEL = process.env.AI_ASSISTANT_MODEL || "openai/gpt-5-mini"

export type AssistantOutcome =
  // Not this message's turn: taken over, a newer one came, or already taken.
  | "skipped"
  // The assistant is off (or there's no model configured).
  | "off"
  | "limited"
  | "answered"
  // It made the customer's booking.
  | "booked"
  | "handedOff"
  | "failed"
  // A newer message or staff came while it thought: the answer isn't sent.
  | "dropped"

interface InboundRef {
  id: string
  receivedAt: Date
}

/**
 * Takes the message for the assistant: only the conversation's latest inbound
 * one, not taken over, and once (a redelivered event or another replica finds
 * it taken).
 */
async function claim(
  conversationId: string,
  message: InboundRef
): Promise<Conversation | null> {
  const rows = await db
    .update(conversation)
    .set({ botMessageId: message.id })
    .where(
      and(
        eq(conversation.id, conversationId),
        isNull(conversation.takenOverAt),
        eq(conversation.lastInboundAt, message.receivedAt),
        or(
          isNull(conversation.botMessageId),
          ne(conversation.botMessageId, message.id)
        )
      )
    )
    .returning()
  return rows.at(0) ?? null
}

/** Still the latest message, and still the assistant's to answer. */
async function stillCurrent(
  conversationId: string,
  message: InboundRef
): Promise<boolean> {
  const row = (
    await db
      .select({
        takenOverAt: conversation.takenOverAt,
        lastInboundAt: conversation.lastInboundAt,
      })
      .from(conversation)
      .where(eq(conversation.id, conversationId))
  ).at(0)
  return (
    !!row &&
    !row.takenOverAt &&
    row.lastInboundAt?.getTime() === message.receivedAt.getTime()
  )
}

async function customersOf(
  row: Conversation
): Promise<{ id: string; fullName: string }[]> {
  if (row.customerId) {
    const found = await requireOrganizationCustomer(row.customerId)
    return [{ id: found.id, fullName: found.fullName }]
  }
  return candidateCustomers(row)
}

function todayText(timezone: string, now: Date, receivedAt: Date) {
  const at = (when: Date) => {
    const { date, time } = nowInZone(timezone, when)
    const weekday = weekdayLabel(date).toLowerCase()
    const [y, m, d] = date.split("-")
    return { day: `${weekday} ${d}/${m}/${y} (${date})`, time }
  }
  const today = at(now)
  const written = at(receivedAt)
  return {
    today: today.day,
    now: today.time,
    ...(answersLate(receivedAt, now)
      ? { writtenAt: `${written.day} a las ${written.time}` }
      : {}),
  }
}

/** The organization's active clubs, with what the assistant can tell of each. */
async function organizationClubs(): Promise<AssistantClub[]> {
  return Promise.all(
    (await listActiveClubs()).map(({ id }) =>
      withClubScope(id, async () => {
        const [profile, { hours }, faq] = await Promise.all([
          loadBroadcastClub(id),
          getReservationSettingsRecord(id),
          getClubFaqRecord(id),
        ])
        return { id, ...profile, hours, faq }
      })
    )
  )
}

/**
 * Moves a conversation to the club its hand-off or booking is for, unless
 * staff took it
 * meanwhile. Returns the club it's in.
 */
async function moveToClub(
  row: Conversation,
  clubId: string
): Promise<string | null> {
  if (clubId === row.clubId) return clubId
  const moved = await db
    .update(conversation)
    .set({ clubId, updatedAt: new Date() })
    .where(and(eq(conversation.id, row.id), isNull(conversation.takenOverAt)))
    .returning({ id: conversation.id })
  return moved.length > 0 ? clubId : null
}

/**
 * Leaves a booking its customer wasn't told about in front of staff, named in
 * the inbox: the thread has no message about it.
 */
async function flagUntoldBooking(
  conversationId: string,
  text: string
): Promise<void> {
  const now = new Date()
  await db
    .update(conversation)
    .set({
      needsAttention: true,
      lastMessageText: messagePreview(text),
      lastMessageDirection: null,
      lastMessageAt: now,
      updatedAt: now,
    })
    .where(eq(conversation.id, conversationId))
}

interface Plan {
  system: string
  tools: ReturnType<typeof buildCustomerTools>
}

async function planReply(
  row: Conversation,
  now: Date,
  message: InboundRef,
  thread: readonly string[],
  onHandOff: (handOff: HandOff) => void,
  onBooking: AssistantBooking["onResult"]
): Promise<Plan | "off" | "limited"> {
  const settings = await getOrganizationCommunicationsRecord()
  if (!settings.botEnabled) return "off"
  const organization =
    (await getOrganizationRecord(organizationScope()))?.name ?? ""
  if (!(await claimConversationReply(row.id, now))) return "limited"
  if (!(await claimDailyReply(settings.botDailyLimit, now))) return "limited"

  const customers = await customersOf(row)
  const clubs = await organizationClubs()
  const sender = await ownSender(row.channel, row.senderId)
  const home = clubs.find((c) => c.id === sender?.clubId)
  // With nobody, or a family's phone, staff book.
  const canBook = settings.botCanBook && customers.length === 1
  return {
    system: assistantInstructions({
      canBook,
      clubs,
      homeClub: home?.name,
      organization,
      organizationFaq: settings.faq,
      channel: row.channel,
      customers: customers.map((c) => c.fullName),
      ...todayText(await organizationTimeZone(), now, message.receivedAt),
    }),
    tools: buildCustomerTools({
      clubs,
      homeClubId: home?.id,
      customerIds: customers.map((c) => c.id),
      thread,
      now,
      message,
      onHandOff,
      booking: canBook
        ? {
            conversationId: row.id,
            customerId: customers[0].id,
            offer: row.botOffer,
            onResult: onBooking,
          }
        : undefined,
    }),
  }
}

/**
 * Answers one inbound message, if it's the assistant's to answer. Returns
 * what came of it; never throws for the model's or the service's failures
 * (the conversation stays flagged for staff).
 */
export async function answerConversation(
  conversationId: string,
  message: InboundRef,
  options: { model?: LanguageModel; now?: Date } = {}
): Promise<AssistantOutcome> {
  const now = options.now ?? new Date()
  if (!options.model && !process.env.AI_GATEWAY_API_KEY) return "off"
  if (!(await getOrganizationCommunicationsRecord()).enabled) return "off"
  const row = await claim(conversationId, message)
  if (!row) return "skipped"

  // Set by the tools while the model runs.
  const state = {
    handOff: null as string | null,
    handOffClubId: null as string | null,
    tokens: 0,
    booking: null as Parameters<AssistantBooking["onResult"]>[0] | null,
  }
  const run = async (): Promise<AssistantOutcome> => {
    // Before any limit is counted: nothing to answer costs nothing.
    const page = await service.listConversationMessages(
      organizationScope(),
      row.senderId,
      row.contactId,
      { limit: BOT_CONTEXT_MESSAGES }
    )
    const messages = modelThread([...page.messages].reverse())
    if (messages.length === 0) return "skipped"
    const plan = await planReply(
      row,
      now,
      message,
      messages.map((m) => m.content),
      (handOff) => {
        state.handOff = handOff.reason
        state.handOffClubId = handOff.clubId
      },
      (result) => {
        state.booking = result
      }
    )
    if (plan === "off" || plan === "limited") return plan

    // The model's answer, or "" when it failed, timed out or said nothing.
    let text = ""
    try {
      const result = await generateText({
        model: options.model ?? gateway(MODEL),
        system: plan.system,
        messages,
        tools: plan.tools,
        stopWhen: isStepCount(BOT_MAX_STEPS),
        maxOutputTokens: BOT_MAX_OUTPUT_TOKENS,
        providerOptions: BOT_PROVIDER_OPTIONS,
        timeout: BOT_TIMEOUT_MS,
      })
      text = result.text.trim()
      state.tokens = result.totalUsage.totalTokens ?? 0
      if (isRefusal(text)) {
        logger.warn({ conversationId, text }, "customer assistant refused")
        text = ""
      } else if (state.booking) {
        // The server writes that answer (below).
      } else if (!text)
        logger.warn(
          {
            conversationId,
            finishReason: result.finishReason,
            tokens: state.tokens,
          },
          "customer assistant gave no answer"
        )
      else if (state.handOff === null && promisesStaff(text)) {
        // It said the club has the request but told nobody: hand off for it.
        logger.warn({ conversationId }, "customer assistant forgot to hand off")
        state.handOff = "Le dijo al cliente que el club le va a responder"
      }
    } catch (err) {
      logger.warn({ err, conversationId }, "customer assistant failed")
    } finally {
      await addBotTokens(state.tokens, now)
    }
    // An offer or a booking is told in the server's words, whatever the model
    // wrote, or if it failed after it.
    const { booking } = state
    const booked = booking && "booked" in booking ? booking : null
    const offered = booking && "offered" in booking ? booking : null
    if (booked) text = bookedText(booked.text)
    else if (offered) text = offerText(offered.text)
    // Without an answer it still hands off, so the customer isn't left
    // waiting in silence: told staff will write, and left flagged for them.
    const handedOff = state.handOff !== null || !text
    const reply = text || HANDOFF_REPLY
    // A booking is always told, even if they wrote again meanwhile.
    if (!booked && !(await stillCurrent(conversationId, message)))
      return "dropped"

    const movesTo =
      state.handOffClubId ??
      booked?.booked.clubId ??
      offered?.offered.clubId ??
      null
    const clubId = (movesTo && (await moveToClub(row, movesTo))) || row.clubId
    try {
      await service.sendMessage(organizationScope(), {
        senderId: row.senderId,
        to: row.contactId,
        text: reply,
        metadata: {
          ...conversationMetadata(row, "assistant", clubId),
          ...(handedOff
            ? { handOffReason: state.handOff ?? "No pudo responder" }
            : {}),
          ...(booked ? { reservationId: booked.booked.id } : {}),
        },
        idempotencyKey: `assistant:${message.id}`,
      })
    } catch (err) {
      logger.warn({ err, conversationId }, "customer assistant reply refused")
      if (booked)
        await flagUntoldBooking(conversationId, untoldBookingText(booked.text))
      return "failed"
    }
    const sentAt = new Date()
    await db
      .update(conversation)
      .set({
        needsAttention: handedOff,
        // Only an offer they were sent can be accepted.
        ...(offered
          ? {
              botOffer: {
                ...offered.offered,
                offeredAt: sentAt.toISOString(),
              },
            }
          : {}),
        lastMessageAt: sentAt,
        lastMessageText: messagePreview(reply),
        lastMessageDirection: "out",
        updatedAt: sentAt,
      })
      .where(
        and(
          eq(conversation.id, conversationId),
          eq(conversation.lastInboundAt, message.receivedAt)
        )
      )
    logger.info(
      { conversationId, tokens: state.tokens, handOff: state.handOff },
      "customer assistant answered"
    )
    if (!text && state.handOff === null) return "failed"
    if (handedOff) return "handedOff"
    return booked ? "booked" : "answered"
  }

  const outcome = await run()
  recordBotReply({
    club: row.clubId ?? "unknown",
    outcome,
    tokens: state.tokens,
  })
  return outcome
}

/**
 * Answers the customer's last message once staff hand the conversation back
 * with it still unanswered (they took it, or forgot to hand it back, before
 * it came). Nothing when something was sent after it, it has no text, or
 * WhatsApp's 24-hour window has closed (the assistant writes free text).
 */
export async function answerLatestMessage(
  row: Pick<
    Conversation,
    "id" | "channel" | "senderId" | "contactId" | "lastInboundAt"
  >,
  options: { model?: LanguageModel; now?: Date } = {}
): Promise<AssistantOutcome> {
  const receivedAt = row.lastInboundAt
  if (!receivedAt || !replyWindow(row.channel, receivedAt, options.now).open)
    return "skipped"
  const page = await service.listConversationMessages(
    organizationScope(),
    row.senderId,
    row.contactId,
    { limit: 1 }
  )
  const latest = page.messages.at(0)
  if (latest?.direction !== "in" || !assistantAnswers(latest)) return "skipped"
  return answerConversation(row.id, { id: latest.id, receivedAt }, options)
}

// In the background, so the caller (the service's event, which waits 10
// seconds, or staff's click) doesn't wait for the model. A crash loses only
// the answer: the conversation stays flagged for staff.
function inBackground(
  conversationId: string,
  answer: () => Promise<AssistantOutcome>
): void {
  const organizationId = organizationScope()
  void withOrganizationScope(organizationId, answer).catch((err: unknown) =>
    logger.error({ err, conversationId }, "customer assistant crashed")
  )
}

/** Runs the assistant on a message after its event is answered. */
export function startAssistant(
  conversationId: string,
  message: InboundRef
): void {
  inBackground(conversationId, () =>
    answerConversation(conversationId, message)
  )
}

/** Runs the assistant on a handed-back conversation's last message. */
export function startAssistantOnHandBack(
  row: Parameters<typeof answerLatestMessage>[0]
): void {
  inBackground(row.id, () => answerLatestMessage(row))
}
