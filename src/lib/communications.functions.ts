import { createServerFn } from "@tanstack/react-start"
import { botUsageToday } from "@/lib/bot-usage.server"
import { z } from "zod"
import { requirePermission } from "@/lib/auth.server"
import {
  getClubFaqRecord,
  getOrganizationCommunicationsRecord,
  updateClubFaqRecord,
  updateOrganizationCommunicationsRecord,
} from "@/lib/communication-settings.server"
import { requireCommunications } from "@/lib/communications-access.server"
import {
  BOT_DAILY_LIMIT,
  FAQ_MAX_LENGTH,
  PHONE_COUNTRY_CODES,
  REMINDER_HOURS,
} from "@/lib/communications"
import { listSenders } from "@/lib/whatsapp-senders.server"
import {
  listActiveClubs,
  requireActiveClub,
} from "@/lib/organization-clubs.server"
import { reminderWarnings } from "@/lib/reservation-reminders.server"
import { estimateReminderCost } from "@/lib/reminder-cost.server"
import { listCustomerMessageRecords } from "@/lib/customer-messages.server"
import { AppError } from "@/lib/errors"
import { getTelegramBot } from "@/lib/telegram.server"

export type { ReminderCostEstimate } from "@/lib/reminder-cost.server"
export type {
  CustomerMessage,
  CustomerMessagePage,
} from "@/lib/customer-messages.server"

// The organization's communications settings: the switch and the phones'
// country (Settings → Organización), and the rest, with each club's FAQ
// (Comunicaciones → Ajustes). Owner and Admin only.

const faq = z.string().trim().max(FAQ_MAX_LENGTH)

export const getOrganizationCommunications = createServerFn({
  method: "GET",
}).handler(async () => {
  await requirePermission("communications:manage")
  return {
    ...(await getOrganizationCommunicationsRecord()),
    senders: await listSenders(),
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
  const clubs = await listActiveClubs()
  return {
    organization: await getOrganizationCommunicationsRecord(),
    clubs: await Promise.all(
      clubs.map(async (club) => ({
        ...club,
        faq: await getClubFaqRecord(club.id),
      }))
    ),
    senders: await listSenders(),
    reminderCost: await estimateReminderCost(),
    reminderWarnings: await reminderWarnings(),
    botUsage: await botUsageToday(),
  }
})

/** The numbers a broadcast can go out from. */
export const listWhatsappSenders = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCommunications()
    return listSenders()
  }
)

const settingsPatch = z
  .object({
    faq,
    botEnabled: z.boolean(),
    botDailyLimit: z
      .number()
      .int()
      .min(BOT_DAILY_LIMIT.min)
      .max(BOT_DAILY_LIMIT.max),
    botCanBook: z.boolean(),
    remindersEnabled: z.boolean(),
    reminderHoursBefore: z
      .number()
      .int()
      .min(REMINDER_HOURS.min)
      .max(REMINDER_HOURS.max),
  })
  .partial()

export const updateCommunicationsSettings = createServerFn({ method: "POST" })
  .validator((data: unknown) => settingsPatch.parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return updateOrganizationCommunicationsRecord(data)
  })

export const updateClubFaq = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ clubId: z.string().min(1), faq }).parse(data)
  )
  .handler(async ({ data }) => {
    await requireCommunications()
    await requireActiveClub(data.clubId)
    await updateClubFaqRecord(data.clubId, data.faq)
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
