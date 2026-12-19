import { listClubRecords } from "@/lib/clubs.server"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { whatsappNumber } from "@/lib/whatsapp-numbers"
import * as service from "@/lib/communications-service.server"
import { requireOrganizationCustomer } from "@/lib/customers.server"
import { messageKindLabel, metadataString } from "@/lib/message-log"
import type { MessageStatus } from "@/lib/message-log"
import { organizationScope } from "@/lib/organization-scope.server"
import { customerChatIds } from "@/lib/telegram.server"

// A customer's message log (no auth), read from the communications service
// on both channels at once: WhatsApp by the customer's phone as WhatsApp
// knows it (whatsapp-numbers.ts), which is also how replies arrive, and
// Telegram by the chats linked to them. Customers are organization-wide, so
// it spans every club. A family shares a phone or a chat, so a message the
// app sent to another customer on it is marked rather than hidden.

const PAGE_SIZE = 30

export interface CustomerMessage {
  id: string
  channel: service.Channel
  direction: "in" | "out"
  kindLabel: string
  body: string
  status: MessageStatus
  error: string | null
  clubName: string | null
  campaignName: string | null
  // Sent to another customer with the same phone or chat.
  sharedPhone: boolean
  createdAt: string
}

export interface CustomerMessagePage {
  // Null when the customer's phone can't be a WhatsApp number.
  phone: string | null
  // Whether a Telegram chat is linked to them.
  telegram: boolean
  messages: CustomerMessage[]
  nextCursor: string | null
}

export async function listCustomerMessageRecords(
  customerId: string,
  cursor?: string
): Promise<CustomerMessagePage> {
  const found = await requireOrganizationCustomer(customerId)
  const { defaultCountry } = await getOrganizationCommunicationsRecord()
  const phone = whatsappNumber(found.phone, defaultCountry)
  const chats = await customerChatIds(customerId)
  const contacts = [
    ...(phone ? [{ channel: "whatsapp" as const, contactId: phone }] : []),
    ...chats.map((chatId) => ({
      channel: "telegram" as const,
      contactId: chatId,
    })),
  ]
  if (contacts.length === 0)
    return { phone: null, telegram: false, messages: [], nextCursor: null }

  const page = await service.listMessages(organizationScope(), {
    contacts,
    cursor,
    limit: PAGE_SIZE,
  })
  const clubNames = new Map(
    (await listClubRecords()).map((c) => [c.id, c.name])
  )
  return {
    phone,
    telegram: chats.length > 0,
    nextCursor: page.nextCursor,
    messages: page.messages.map((m) => {
      const clubId = metadataString(m.metadata, "clubId")
      const taggedCustomer = metadataString(m.metadata, "customerId")
      return {
        id: m.id,
        channel: m.channel,
        direction: m.direction,
        kindLabel: messageKindLabel(
          m.direction,
          metadataString(m.metadata, "purpose")
        ),
        body: m.body,
        status: m.status,
        error: m.error,
        clubName: clubId ? (clubNames.get(clubId) ?? null) : null,
        campaignName: metadataString(m.metadata, "campaignName") ?? null,
        sharedPhone:
          taggedCustomer !== undefined && taggedCustomer !== customerId,
        createdAt: m.createdAt,
      }
    }),
  }
}
