import { createServerFn } from "@tanstack/react-start"
import { botUsageToday } from "@/lib/bot-usage.server"
import { z } from "zod"
import { requireClubId, requirePermission } from "@/lib/auth.server"
import {
  getClubCommunicationsRecord,
  getOrganizationCommunicationsRecord,
  requireCommunications,
  updateClubCommunicationsRecord,
  updateOrganizationCommunicationsRecord,
} from "@/lib/communication-settings.server"
import {
  BOT_DAILY_LIMIT,
  FAQ_MAX_LENGTH,
  PHONE_COUNTRY_CODES,
  REMINDER_HOURS,
  SENDER_MODES,
} from "@/lib/communications"
import { getClubSenders, getSharedSender } from "@/lib/whatsapp-senders.server"
import { estimateReminderCost } from "@/lib/reminder-cost.server"
import { listCustomerMessageRecords } from "@/lib/customer-messages.server"
import { AppError } from "@/lib/errors"
import { getTelegramBot } from "@/lib/telegram.server"

export type { ReminderCostEstimate } from "@/lib/reminder-cost.server"
export type {
  CustomerMessage,
  CustomerMessagePage,
} from "@/lib/customer-messages.server"

// The communications switches and settings: the organization's (Settings →
// Organización, and its FAQ in Comunicaciones → Ajustes) and the active
// club's (Comunicaciones → Ajustes). Owner and Admin only.

const faq = z.string().max(FAQ_MAX_LENGTH)

export const getOrganizationCommunications = createServerFn({
  method: "GET",
}).handler(async () => {
  await requirePermission("communications:manage")
  return {
    ...(await getOrganizationCommunicationsRecord()),
    sharedSender: await getSharedSender(),
    telegramBot: (await getTelegramBot())?.username ?? null,
  }
})

// Turning the module on or off isn't gated on it being on.
export const setCommunicationsEnabled = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ enabled: z.boolean() }).parse(data))
  .handler(async ({ data }) => {
    await requirePermission("communications:manage")
    return updateOrganizationCommunicationsRecord({ enabled: data.enabled })
  })

// How customers' phones without a country code are read, for every club.
export const setPhoneCountry = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ defaultCountry: z.enum(PHONE_COUNTRY_CODES) }).parse(data)
  )
  .handler(async ({ data }) => {
    await requirePermission("communications:manage")
    return updateOrganizationCommunicationsRecord(data)
  })

export const getCommunicationsSettings = createServerFn({
  method: "GET",
}).handler(async () => {
  await requireCommunications()
  const clubId = await requireClubId("communications:manage")
  return {
    organization: await getOrganizationCommunicationsRecord(),
    club: await getClubCommunicationsRecord(clubId),
    senders: await getClubSenders(clubId),
    reminderCost: await estimateReminderCost(clubId),
    botUsage: await botUsageToday(clubId),
  }
})

export const updateOrganizationFaq = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ faq }).parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return updateOrganizationCommunicationsRecord({ faq: data.faq.trim() })
  })

const clubPatch = z
  .object({
    enabled: z.boolean(),
    senderMode: z.enum(SENDER_MODES),
    botEnabled: z.boolean(),
    faq: faq.transform((s) => s.trim()),
    remindersEnabled: z.boolean(),
    reminderHoursBefore: z
      .number()
      .int()
      .min(REMINDER_HOURS.min)
      .max(REMINDER_HOURS.max),
    botDailyLimit: z
      .number()
      .int()
      .min(BOT_DAILY_LIMIT.min)
      .max(BOT_DAILY_LIMIT.max),
  })
  .partial()

export const updateClubCommunications = createServerFn({ method: "POST" })
  .validator((data: unknown) => clubPatch.parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return updateClubCommunicationsRecord(
      await requireClubId("communications:manage"),
      data
    )
  })

// A customer's WhatsApp log, in every club: Owner, Admin and Manager
// (communications:view), read only, when the organization uses the module.
export const listCustomerMessages = createServerFn({ method: "GET" })
  .validator((data: unknown) =>
    z
      .object({
        customerId: z.string().min(1),
        cursor: z.string().min(1).max(500).optional(),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    await requirePermission("communications:view")
    if (!(await getOrganizationCommunicationsRecord()).enabled)
      throw new AppError(
        "errors.communications.disabled",
        "Las comunicaciones están desactivadas para la organización."
      )
    return listCustomerMessageRecords(data.customerId, data.cursor)
  })
