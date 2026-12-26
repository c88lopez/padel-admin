import { gateway, generateText, isStepCount } from "ai"
import type { LanguageModel } from "ai"
import { and, asc, eq, isNull, ne, or } from "drizzle-orm"
import { db } from "@/db"
import { club, conversation } from "@/db/schema"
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
import type { AssistantClub, ClubPlace } from "@/lib/assistant"
import {
  buildChooseClubTools,
  buildCustomerTools,
} from "@/lib/ai/customer-tools.server"
import type { HandOff } from "@/lib/ai/customer-tools.server"
import {
  addBotTokens,
  claimClubReply,
  claimConversationReply,
} from "@/lib/bot-usage.server"
import {
  getClubCommunicationsRecord,
  getOrganizationCommunicationsRecord,
} from "@/lib/communication-settings.server"
import * as service from "@/lib/communications-service.server"
import { senderClubs } from "@/lib/conversation-inbound.server"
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
// in front of them. Doesn't create or change bookings.

// `||` so an empty value falls back. Not the staff assistant's gpt-5-nano:
// replaying a booking request, nano promised to pass it to the club without
// calling handOff in 2 of 3 runs, so staff were never told; gpt-5-mini called
// it every time.
const MODEL = process.env.AI_ASSISTANT_MODEL || "openai/gpt-5-mini"

export type AssistantOutcome =
  // Not this message's turn: taken over, a newer one came, or already taken.
  | "skipped"
  // The assistant is off for the club (or there's no model configured).
  | "off"
  | "limited"
  | "answered"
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

/**
 * The organization's active clubs, where any of its customers can play: with
 * communications on or not, since only their free times are told.
 */
async function organizationClubs(): Promise<ClubPlace[]> {
  const rows = await db
    .select({ id: club.id })
    .from(club)
    .where(
      and(
        eq(club.organizationId, organizationScope()),
        eq(club.status, "active")
      )
    )
    .orderBy(asc(club.name))
  return Promise.all(
    rows.map(({ id }) =>
      withClubScope(id, async () => {
        const { name, address } = await loadBroadcastClub(id)
        return { id, name, address }
      })
    )
  )
}

// The clubs a shared number's conversation can be set to, when its club isn't
// known. None when the assistant is off in all of them.
async function choosableClubs(
  row: Conversation,
  clubs: readonly ClubPlace[]
): Promise<ClubPlace[]> {
  const candidates = (await senderClubs(row.channel, row.senderId))?.candidates
  const choosable = clubs.filter((c) => candidates?.includes(c.id))
  const enabled = await Promise.all(
    choosable.map(({ id }) =>
      withClubScope(
        id,
        async () => (await getClubCommunicationsRecord(id)).botEnabled
      )
    )
  )
  return enabled.some(Boolean) ? choosable : []
}

/**
 * Moves a conversation to the club its hand-off is for, so that club's staff
 * get it: only on a shared number that club uses (a club's own number stays
 * with it, and the reason names the other club). Returns the club it's in.
 */
async function moveToHandOffClub(
  row: Conversation,
  clubId: string
): Promise<string | null> {
  if (clubId === row.clubId) return clubId
  const sender = await senderClubs(row.channel, row.senderId)
  if (!sender || sender.senderClubId || !sender.candidates.includes(clubId))
    return null
  const moved = await db
    .update(conversation)
    .set({ clubId, updatedAt: new Date() })
    .where(and(eq(conversation.id, row.id), isNull(conversation.takenOverAt)))
    .returning({ id: conversation.id })
  return moved.length > 0 ? clubId : null
}

/** What the assistant can tell about a club. */
async function clubDetails(clubId: string): Promise<AssistantClub> {
  return withClubScope(clubId, async () => {
    const [profile, { hours }, { faq }] = await Promise.all([
      loadBroadcastClub(clubId),
      getReservationSettingsRecord(clubId),
      getClubCommunicationsRecord(clubId),
    ])
    return { ...profile, hours, faq }
  })
}

interface Plan {
  clubId: string | null
  system: string
  tools: ReturnType<typeof buildCustomerTools | typeof buildChooseClubTools>
}

async function planReply(
  row: Conversation,
  now: Date,
  receivedAt: Date,
  thread: readonly string[],
  onHandOff: (handOff: HandOff) => void
): Promise<Plan | "off" | "limited"> {
  const organization =
    (await getOrganizationRecord(organizationScope()))?.name ?? ""
  const { faq: organizationFaq } = await getOrganizationCommunicationsRecord()
  const customers = await customersOf(row)
  const clubs = await organizationClubs()
  const tools = {
    clubs,
    customerIds: customers.map((c) => c.id),
    thread,
    now,
    onHandOff,
  }
  const base = {
    clubs,
    organization,
    organizationFaq,
    channel: row.channel,
    customers: customers.map((c) => c.fullName),
  }

  if (!row.clubId) {
    const choosable = await choosableClubs(row, clubs)
    if (choosable.length < 2) return "off"
    if (!(await claimConversationReply(row.id, now))) return "limited"
    const [{ id: firstId }] = choosable
    const { timezone } = await withClubScope(firstId, () =>
      getReservationSettingsRecord(firstId)
    )
    return {
      clubId: null,
      system: assistantInstructions({
        ...base,
        ...todayText(timezone, now, receivedAt),
      }),
      tools: buildChooseClubTools({
        ...tools,
        choosable,
        onChooseClub: async (clubId) => {
          await db
            .update(conversation)
            .set({ clubId, updatedAt: new Date() })
            .where(
              and(eq(conversation.id, row.id), isNull(conversation.clubId))
            )
          return clubDetails(clubId)
        },
      }),
    }
  }

  const clubId = row.clubId
  const settings = await getClubCommunicationsRecord(clubId)
  if (!settings.enabled || !settings.botEnabled) return "off"
  if (!(await claimConversationReply(row.id, now))) return "limited"
  if (!(await claimClubReply(clubId, settings.botDailyLimit, now)))
    return "limited"
  const [details, { timezone }] = await Promise.all([
    clubDetails(clubId),
    getReservationSettingsRecord(clubId),
  ])
  return {
    clubId,
    system: assistantInstructions({
      ...base,
      ...todayText(timezone, now, receivedAt),
      club: details,
    }),
    tools: buildCustomerTools(tools),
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
      message.receivedAt,
      messages.map((m) => m.content),
      (handOff) => {
        state.handOff = handOff.reason
        state.handOffClubId = handOff.clubId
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
      if (plan.clubId) await addBotTokens(plan.clubId, state.tokens, now)
    }
    // Without an answer it still hands off, so the customer isn't left
    // waiting in silence: told staff will write, and left flagged for them.
    const handedOff = state.handOff !== null || !text
    const reply = text || HANDOFF_REPLY
    if (!(await stillCurrent(conversationId, message))) return "dropped"

    const clubId =
      (state.handOffClubId &&
        (await moveToHandOffClub(row, state.handOffClubId))) ||
      (plan.clubId ?? (await currentClubId(conversationId)))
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
        },
        idempotencyKey: `assistant:${message.id}`,
      })
    } catch (err) {
      logger.warn({ err, conversationId }, "customer assistant reply refused")
      return "failed"
    }
    const sentAt = new Date()
    await db
      .update(conversation)
      .set({
        needsAttention: handedOff,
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
    return handedOff ? "handedOff" : "answered"
  }

  const outcome = row.clubId
    ? await withClubScope(row.clubId, run)
    : await run()
  recordBotReply({
    club: row.clubId ?? "unknown",
    outcome,
    tokens: state.tokens,
  })
  return outcome
}

async function currentClubId(conversationId: string): Promise<string | null> {
  const rows = await db
    .select({ clubId: conversation.clubId })
    .from(conversation)
    .where(eq(conversation.id, conversationId))
  return rows.at(0)?.clubId ?? null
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
