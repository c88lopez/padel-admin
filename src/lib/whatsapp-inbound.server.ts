import { startAssistant } from "@/lib/ai/customer-assistant.server"
import { assistantAnswers } from "@/lib/assistant"
import * as service from "@/lib/communications-service.server"
import { optKeywordReply } from "@/lib/conversations"
import { recordInboundMessage } from "@/lib/conversation-inbound.server"
import type { InboundMessage } from "@/lib/conversation-inbound.server"
import { optKeyword } from "@/lib/opt-keywords"
import { handleReservationReply } from "@/lib/reservation-replies.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { getOrganizationRecord } from "@/lib/organizations.server"
import {
  customersWithPhone,
  setWhatsappConsent,
} from "@/lib/whatsapp-contacts.server"

/**
 * A customer's WhatsApp message (no auth): BAJA and ALTA change the phone's
 * consent and get a fixed answer; a reminder's buttons answer for their
 * booking (reservation-replies.server.ts); anything else goes to the inbox, flagged
 * for staff until the assistant answers it. Runs again when the
 * service redelivers the event: consent is an upsert, the answer's key is
 * the message's, and the inbox counts a message once.
 */
export async function handleWhatsappMessage(
  message: InboundMessage & { kind: string; buttonPayload?: string | null }
): Promise<void> {
  const customers = await customersWithPhone(message.contactId)
  const customerIds = customers.map((c) => c.id)
  if (await handleReservationReply(message, customerIds)) return
  const keyword = message.kind === "text" ? optKeyword(message.body) : null
  if (keyword) {
    // Consent is kept by the phone's digits as typed on the customer, which
    // may lack the country code: set it on those and on the number itself.
    const keys = new Set([
      message.contactId,
      ...customers.flatMap((c) => (c.phoneKey ? [c.phoneKey] : [])),
    ])
    for (const key of keys)
      await setWhatsappConsent(
        key,
        keyword === "opt_out" ? "opted_out" : "opted_in",
        "customer",
        null
      )
    const organization =
      (await getOrganizationRecord(organizationScope()))?.name ?? ""
    await service.sendMessage(organizationScope(), {
      senderId: message.senderId,
      to: message.contactId,
      text: optKeywordReply(keyword, organization),
      metadata: { purpose: "keyword" },
      idempotencyKey: `whatsapp-reply:${message.id}`,
    })
  }
  const filed = await recordInboundMessage(message, {
    customerIds,
    needsAttention: !keyword,
  })
  if (filed?.isNew && !keyword && assistantAnswers(message))
    startAssistant(filed.conversationId, message)
}
