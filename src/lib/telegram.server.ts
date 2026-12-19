import { and, eq, like, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { customer, telegramBot, telegramContact } from "@/db/schema"
import type { TelegramBot } from "@/db/schema"
import { ApiError } from "@/lib/api-auth"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import * as service from "@/lib/communications-service.server"
import type { WhatsappConsent } from "@/lib/communications"
import { requireOrganizationCustomer } from "@/lib/customers.server"
import { AppError } from "@/lib/errors"
import { logger } from "@/lib/logger.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { getOrganizationRecord } from "@/lib/organizations.server"
import {
  botAction,
  botTexts,
  nextConsent,
  SHARE_PHONE_LABEL,
} from "@/lib/telegram-bot"
import {
  linkToken,
  readLinkToken,
  telegramLink,
} from "@/lib/telegram-link.server"
import { whatsappNumber } from "@/lib/whatsapp-numbers"

// The organization's Telegram bot and the customers linked to it (no auth).
// The platform API provisions the bot; customers link their chat with their
// personal link or by sharing their phone with the bot, whose answers come
// from telegram-bot.ts. See "Telegram: a second channel" in the workspace's
// communications.plan.md.

export const botInput = z.object({
  botToken: z.string().trim().min(1).max(200),
  label: z.string().trim().max(100).default(""),
})
export type BotInput = z.output<typeof botInput>

export type BotRecord = Pick<TelegramBot, "id" | "username" | "label">

const botColumns = {
  id: telegramBot.id,
  username: telegramBot.username,
  label: telegramBot.label,
}

export async function getTelegramBot(): Promise<BotRecord | null> {
  const rows = await db
    .select(botColumns)
    .from(telegramBot)
    .where(eq(telegramBot.organizationId, organizationScope()))
  return rows.at(0) ?? null
}

/**
 * Registers the organization's bot, or gives it a new token: in the service
 * first, inside the transaction, so a token Telegram refuses leaves nothing
 * behind. The service checks the token and answers with the bot's username.
 */
export async function putTelegramBotRecord(
  input: BotInput
): Promise<{ bot: BotRecord; created: boolean }> {
  const organizationId = organizationScope()
  return db.transaction(async (tx) => {
    const existing = (
      await tx
        .select(botColumns)
        .from(telegramBot)
        .where(eq(telegramBot.organizationId, organizationId))
        .for("update")
    ).at(0)
    const id = existing?.id ?? crypto.randomUUID()
    let registered: service.ServiceSender
    try {
      registered = await service.putSender(organizationId, id, {
        channel: "telegram",
        botToken: input.botToken,
        label: input.label,
      })
    } catch (error) {
      if (
        error instanceof service.ServiceError &&
        (error.status === 400 || error.status === 409)
      )
        throw new ApiError(error.status, error.message)
      throw error
    }
    const values = {
      username: registered.botUsername ?? "",
      label: input.label,
      updatedAt: new Date(),
    }
    const written = existing
      ? await tx
          .update(telegramBot)
          .set(values)
          .where(eq(telegramBot.id, id))
          .returning(botColumns)
      : await tx
          .insert(telegramBot)
          .values({ ...values, id, organizationId })
          .returning(botColumns)
    const bot = written.at(0)
    if (!bot) throw new Error("telegram_bot write returned nothing")
    return { bot, created: !existing }
  })
}

/** Removes the bot here and in the service; its links go with it. */
export async function deleteTelegramBotRecord(): Promise<void> {
  const bot = await getTelegramBot()
  if (!bot) throw new ApiError(404, "The organization has no Telegram bot.")
  try {
    await service.deleteSender(organizationScope(), bot.id)
  } catch (error) {
    if (!(error instanceof service.ServiceError)) throw error
    if (error.status === 409) throw new ApiError(409, error.message)
    if (error.status !== 404) throw error
  }
  await db.delete(telegramBot).where(eq(telegramBot.id, bot.id))
}

// Links are signed with a key derived from BETTER_AUTH_SECRET, which every
// environment already has: a link can't be made up from a customer's id.
function linkSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret)
    throw new AppError(
      "errors.telegram.unavailable",
      "Telegram no está configurado."
    )
  return `telegram-link:${secret}`
}

export interface CustomerTelegram {
  // The organization's bot, or null when it has none.
  botUsername: string | null
  // The customer's personal link, valid for LINK_TTL_DAYS.
  link: string | null
  // The chat it's linked to, when it is.
  contact: { linkedAt: Date; consent: WhatsappConsent } | null
}

export async function getCustomerTelegramRecord(
  customerId: string
): Promise<CustomerTelegram> {
  await requireOrganizationCustomer(customerId)
  const bot = await getTelegramBot()
  if (!bot) return { botUsername: null, link: null, contact: null }
  const contact = (
    await db
      .select({
        linkedAt: telegramContact.linkedAt,
        consent: telegramContact.consent,
      })
      .from(telegramContact)
      .where(
        and(
          eq(telegramContact.botId, bot.id),
          eq(telegramContact.customerId, customerId)
        )
      )
  ).at(0)
  return {
    botUsername: bot.username,
    link: telegramLink(bot.username, linkToken(customerId, linkSecret())),
    contact: contact ?? null,
  }
}

/** Unlinks a customer's chat; the customer can link again with their link. */
export async function unlinkCustomerTelegramRecord(
  customerId: string
): Promise<void> {
  await requireOrganizationCustomer(customerId)
  await db
    .delete(telegramContact)
    .where(
      and(
        eq(telegramContact.organizationId, organizationScope()),
        eq(telegramContact.customerId, customerId)
      )
    )
}

/** The chat each customer is linked to, for choosing a broadcast's channel. */
export async function telegramContactsOf(
  customerIds: readonly string[]
): Promise<Map<string, { chatId: string; consent: WhatsappConsent }>> {
  const bot = await getTelegramBot()
  if (!bot || customerIds.length === 0) return new Map()
  const rows = await db
    .select({
      customerId: telegramContact.customerId,
      chatId: telegramContact.chatId,
      consent: telegramContact.consent,
    })
    .from(telegramContact)
    .where(eq(telegramContact.botId, bot.id))
  const wanted = new Set(customerIds)
  return new Map(
    rows
      .filter((r) => wanted.has(r.customerId))
      .map((r) => [r.customerId, { chatId: r.chatId, consent: r.consent }])
  )
}

/** The chats a customer is linked to, for their message log. */
export async function customerChatIds(customerId: string): Promise<string[]> {
  const rows = await db
    .select({ chatId: telegramContact.chatId })
    .from(telegramContact)
    .where(
      and(
        eq(telegramContact.organizationId, organizationScope()),
        eq(telegramContact.customerId, customerId)
      )
    )
  return rows.map((r) => r.chatId)
}

// What message.received carries, as far as the bot reads it.
export const receivedTelegramMessage = z.object({
  id: z.string().min(1),
  senderId: z.string().min(1),
  channel: z.literal("telegram"),
  contactId: z.string().min(1),
  kind: z.string(),
  body: z.string(),
  buttonPayload: z.string().nullable().default(null),
})
export type ReceivedTelegramMessage = z.output<typeof receivedTelegramMessage>

async function chatRows(botId: string, chatId: string) {
  return db
    .select({
      customerId: telegramContact.customerId,
      consent: telegramContact.consent,
      fullName: customer.fullName,
    })
    .from(telegramContact)
    .innerJoin(customer, eq(customer.id, telegramContact.customerId))
    .where(
      and(eq(telegramContact.botId, botId), eq(telegramContact.chatId, chatId))
    )
}

// Links the customers to the chat. The chat's consent, when it has rows
// already, is theirs too: consent belongs to the person typing.
async function linkChat(
  botId: string,
  chatId: string,
  customerIds: readonly string[]
): Promise<WhatsappConsent> {
  return db.transaction(async (tx) => {
    const current = await tx
      .select({ consent: telegramContact.consent })
      .from(telegramContact)
      .where(
        and(
          eq(telegramContact.botId, botId),
          eq(telegramContact.chatId, chatId)
        )
      )
      .for("update")
    const chatConsent = current.at(0)?.consent
    // Without rows in the chat, a customer linked before (from another chat)
    // keeps their consent; the first one decides for the chat.
    let consent = chatConsent
    for (const customerId of customerIds) {
      const written = await tx
        .insert(telegramContact)
        .values({
          botId,
          customerId,
          chatId,
          consent: consent ?? "unknown",
        })
        .onConflictDoUpdate({
          target: [telegramContact.botId, telegramContact.customerId],
          set: {
            chatId,
            linkedAt: sql`timezone('utc', now())`,
            ...(consent ? { consent } : {}),
          },
        })
        .returning({ consent: telegramContact.consent })
      consent ??= written.at(0)?.consent
    }
    return consent ?? "unknown"
  })
}
// The organization's customers with that phone: a family links all of them.
// Telegram gives the number in international form; customers' phones are
// free text, so both go through whatsappNumber (Argentina's mobile 9 too).
async function customersWithPhone(
  digits: string
): Promise<{ id: string; fullName: string }[]> {
  const { defaultCountry } = await getOrganizationCommunicationsRecord()
  const shared = whatsappNumber(`+${digits}`, defaultCountry) ?? digits
  const tail = shared.slice(-8)
  if (tail.length < 8) return []
  const candidates = await db
    .select({
      id: customer.id,
      fullName: customer.fullName,
      phone: customer.phone,
    })
    .from(customer)
    .where(
      and(
        eq(customer.organizationId, organizationScope()),
        like(customer.phoneKey, `%${tail}`)
      )
    )
  return candidates.filter(
    (c) => whatsappNumber(c.phone, defaultCountry) === shared
  )
}

/**
 * Answers a customer's Telegram message: links the chat (personal link or
 * shared phone) and records consent; the rest waits for the inbox. Runs
 * again when the service redelivers the event: the writes are upserts and
 * the answer's idempotency key is the message's, so it's sent once.
 */
export async function handleTelegramMessage(
  message: ReceivedTelegramMessage
): Promise<void> {
  const bot = await getTelegramBot()
  if (bot?.id !== message.senderId) {
    logger.warn(
      { messageId: message.id },
      "telegram message for a bot this organization doesn't have"
    )
    return
  }
  const chatId = message.contactId
  const organization =
    (await getOrganizationRecord(organizationScope()))?.name ?? ""
  const linked = await chatRows(bot.id, chatId)
  const action = botAction(message, linked.length > 0)

  const reply = (
    text: string,
    extra: Pick<service.MessageInput, "buttons" | "requestContact"> = {}
  ) =>
    service.sendMessage(organizationScope(), {
      senderId: bot.id,
      to: chatId,
      text,
      ...extra,
      metadata: { purpose: "telegram_bot", channel: "telegram", chatId },
      idempotencyKey: `telegram-reply:${message.id}`,
    })
  const askPhone = (text: string) =>
    reply(text, { requestContact: SHARE_PHONE_LABEL })
  const greet = async (customerIds: string[], names: string[]) => {
    const consent = await linkChat(bot.id, chatId, customerIds)
    const hello = botTexts.linked(organization, names)
    if (consent === "unknown")
      await reply(`${hello}\n\n${botTexts.askConsent(organization)}`, {
        buttons: botTexts.consentButtons,
      })
    else await reply(hello)
  }

  switch (action.type) {
    case "link": {
      const customerId = readLinkToken(action.token, linkSecret())
      const found = customerId
        ? await requireOrganizationCustomer(customerId).catch(() => null)
        : null
      if (!found) {
        await askPhone(botTexts.badLink(organization))
        return
      }
      await greet([found.id], [found.fullName])
      return
    }
    case "phone": {
      const matches = await customersWithPhone(action.digits)
      if (matches.length === 0) {
        await reply(botTexts.phoneUnknown(organization))
        return
      }
      await greet(
        matches.map((m) => m.id),
        matches.map((m) => m.fullName)
      )
      return
    }
    case "consent": {
      const current = linked.at(0)
      if (!current) {
        await askPhone(botTexts.askPhone(organization))
        return
      }
      await db
        .update(telegramContact)
        .set({
          consent: nextConsent(current.consent, action.answer),
          consentSource: "customer",
          consentUpdatedByUserId: null,
          consentChangedAt: new Date(),
        })
        .where(
          and(
            eq(telegramContact.botId, bot.id),
            eq(telegramContact.chatId, chatId)
          )
        )
      await reply(botTexts.consent(action.answer))
      return
    }
    case "alreadyLinked":
      await reply(botTexts.alreadyLinked(organization))
      return
    case "askPhone":
      await askPhone(botTexts.askPhone(organization))
      return
    case "none":
      return
  }
}

/**
 * Unlinks a chat Telegram refuses to deliver to: the customer blocked the
 * bot, or deleted their account. The service fails such a message with
 * Telegram's "Forbidden: ..." description.
 */
export async function unlinkBlockedChat(chatId: string): Promise<void> {
  const bot = await getTelegramBot()
  if (!bot) return
  await db
    .delete(telegramContact)
    .where(
      and(eq(telegramContact.botId, bot.id), eq(telegramContact.chatId, chatId))
    )
}
