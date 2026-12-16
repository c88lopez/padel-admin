import { createServerFn } from "@tanstack/react-start"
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
  REMINDER_HOURS,
} from "@/lib/communications"

// The communications switches and settings: the organization's (Settings →
// Organización, and its FAQ in Comunicaciones → Ajustes) and the active
// club's (Comunicaciones → Ajustes). Owner and Admin only.

const faq = z.string().max(FAQ_MAX_LENGTH)

export const getOrganizationCommunications = createServerFn({
  method: "GET",
}).handler(async () => {
  await requirePermission("communications:manage")
  return getOrganizationCommunicationsRecord()
})

// Turning the module on or off isn't gated on it being on.
export const setCommunicationsEnabled = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ enabled: z.boolean() }).parse(data))
  .handler(async ({ data }) => {
    await requirePermission("communications:manage")
    return updateOrganizationCommunicationsRecord({ enabled: data.enabled })
  })

export const getCommunicationsSettings = createServerFn({
  method: "GET",
}).handler(async () => {
  await requireCommunications()
  const clubId = await requireClubId("communications:manage")
  return {
    organization: await getOrganizationCommunicationsRecord(),
    club: await getClubCommunicationsRecord(clubId),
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
