import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requirePermission } from "@/lib/auth.server"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { AppError } from "@/lib/errors"
import {
  getCustomerTelegramRecord,
  getTelegramBot,
  unlinkCustomerTelegramRecord,
} from "@/lib/telegram.server"

// The organization's Telegram bot and customers' links, for the UI. The bot
// itself is provisioned through the platform API.

async function requireEnabled() {
  if (!(await getOrganizationCommunicationsRecord()).enabled)
    throw new AppError(
      "errors.communications.disabled",
      "Las comunicaciones están desactivadas para la organización."
    )
}

/** The bot's username, or null when the organization has none. */
export const getTelegramBotUsername = createServerFn({ method: "GET" }).handler(
  async () => {
    await requirePermission("communications:view")
    return (await getTelegramBot())?.username ?? null
  }
)

const customerInput = (data: unknown) =>
  z.object({ customerId: z.string().min(1) }).parse(data)

/** A customer's personal link and whether a chat is linked to them. */
export const getCustomerTelegram = createServerFn({ method: "GET" })
  .validator(customerInput)
  .handler(async ({ data }) => {
    await requirePermission("communications:view")
    await requireEnabled()
    return getCustomerTelegramRecord(data.customerId)
  })

export const unlinkCustomerTelegram = createServerFn({ method: "POST" })
  .validator(customerInput)
  .handler(async ({ data }) => {
    await requirePermission("communications:manage")
    await unlinkCustomerTelegramRecord(data.customerId)
  })
