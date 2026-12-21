import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { currentClubId, requireClubId } from "@/lib/auth.server"
import {
  getAppSettingsRecord,
  updateAppSettingsRecord,
} from "@/lib/app-settings.server"
import { SALE_EDIT_WINDOWS } from "@/lib/app-settings"
import { STAFF_ROLES } from "@/lib/users"

const generalSchema = z.object({
  address: z.string().trim().max(200),
  phone: z.string().trim().max(50),
  email: z.union([z.literal(""), z.string().trim().email().max(200)]),
  timeFormat: z.enum(["12h", "24h"]),
  weekStart: z.enum(["monday", "sunday"]),
})

const notificationsSchema = z.object({
  channels: z.object({ email: z.boolean() }),
  events: z.object({
    confirmations: z.boolean(),
    cancellations: z.boolean(),
  }),
  inApp: z.object({
    bookings: z.boolean(),
    payments: z.boolean(),
    lowStock: z.boolean(),
    conversations: z.boolean(),
    system: z.boolean(),
  }),
})

const securitySchema = z.object({
  defaultRole: z.enum(STAFF_ROLES),
  passwordMinLength: z.number().int().min(6).max(64),
  passwordRequireUppercase: z.boolean(),
  passwordRequireNumber: z.boolean(),
  passwordRequireSymbol: z.boolean(),
  passwordExpiryDays: z.number().int().min(0).max(365),
  sessionTimeoutMinutes: z.number().int().min(5).max(1440),
})

const salesSchema = z.object({
  editWindowHours: z
    .number()
    .refine((h) => SALE_EDIT_WINDOWS.some((w) => w.hours === h)),
})

const updateInput = z.object({
  general: generalSchema.optional(),
  notifications: notificationsSchema.optional(),
  security: securitySchema.optional(),
  sales: salesSchema.optional(),
})

// Readable by any signed-in user: the timeline formats times with it, the
// notifications drawer filters by it and the new-user form applies the
// password policy.
export const getAppSettings = createServerFn({ method: "GET" }).handler(
  async () => getAppSettingsRecord(await currentClubId())
)

export const updateAppSettings = createServerFn({ method: "POST" })
  .validator((data: unknown) => updateInput.parse(data))
  .handler(async ({ data }) => {
    const clubId = await requireClubId("settings:manage")
    return updateAppSettingsRecord(clubId, data)
  })
