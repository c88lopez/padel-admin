import { eq } from "drizzle-orm"
import { db } from "@/db"
import { conversation } from "@/db/schema"
import type { Conversation } from "@/db/schema"
import { broadcastValues, consentReason } from "@/lib/campaign-recipients"
import { requireClubCommunicationsOn } from "@/lib/communication-settings.server"
import * as service from "@/lib/communications-service.server"
import { messagePreview, replyWindow } from "@/lib/conversations"
import {
  conversationError as fail,
  phoneConsent,
  requireClubConversation,
} from "@/lib/conversations.server"
import { requireOrganizationCustomer } from "@/lib/customers.server"
import {
  assertClubValues,
  loadBroadcastClub,
} from "@/lib/message-campaigns.server"
import { isSendable, renderTemplate, toMetaBody } from "@/lib/message-templates"
import { requireOrganizationTemplate } from "@/lib/message-templates.server"
import { organizationScope } from "@/lib/organization-scope.server"

// Staff writing to a conversation from the inbox: free text, or an approved
// template once WhatsApp's 24-hour window is closed. Writing takes the
// conversation over.

function staffMetadata(row: Conversation, clubId: string) {
  return {
    purpose: "staff",
    clubId,
    ...(row.customerId ? { customerId: row.customerId } : {}),
    ...(row.channel === "telegram"
      ? { channel: "telegram", chatId: row.contactId }
      : {}),
  }
}

// What a staff message changes: the club writing becomes the conversation's,
// it's taken over (the assistant stays out) and nobody needs to look at it.
async function recordStaffMessage(
  row: Conversation,
  clubId: string,
  userId: string,
  text: string
): Promise<void> {
  const now = new Date()
  await db
    .update(conversation)
    .set({
      clubId,
      needsAttention: false,
      takenOverAt: row.takenOverAt ?? now,
      takenOverByUserId: row.takenOverAt ? row.takenOverByUserId : userId,
      lastMessageAt: now,
      lastMessageText: messagePreview(text),
      lastMessageDirection: "out",
      updatedAt: now,
    })
    .where(eq(conversation.id, row.id))
}

/**
 * Staff's free-text reply: any time on Telegram, within 24 hours of the
 * customer's last message on WhatsApp. The key comes from the browser, once
 * per message typed, so a retry doesn't send it twice.
 */
export async function sendConversationReply(
  clubId: string,
  userId: string,
  id: string,
  input: { text: string; key: string }
): Promise<void> {
  await requireClubCommunicationsOn(clubId)
  const row = await requireClubConversation(clubId, id)
  if (!replyWindow(row.channel, row.lastInboundAt).open)
    throw fail(
      "windowClosed",
      "Pasaron 24 horas desde su último mensaje: por WhatsApp solo se le puede escribir con una plantilla aprobada."
    )
  try {
    await service.sendMessage(organizationScope(), {
      senderId: row.senderId,
      to: row.contactId,
      text: input.text,
      metadata: staffMetadata(row, clubId),
      idempotencyKey: `staff:${input.key}`,
    })
  } catch (error) {
    if (error instanceof service.ServiceError)
      throw fail(
        "refused",
        `El servicio de mensajes rechazó la respuesta: ${error.message}`
      )
    throw error
  }
  await recordStaffMessage(row, clubId, userId, input.text)
}

/**
 * An approved broadcast template to one WhatsApp conversation, for when the
 * 24-hour window is closed.
 */
export async function sendConversationTemplate(
  clubId: string,
  userId: string,
  id: string,
  input: { templateId: string; key: string }
): Promise<void> {
  await requireClubCommunicationsOn(clubId)
  const row = await requireClubConversation(clubId, id)
  if (row.channel !== "whatsapp")
    throw fail("notWhatsapp", "Por Telegram se puede escribir texto libre.")
  const template = await requireOrganizationTemplate(input.templateId)
  if (
    template.purpose !== "broadcast" ||
    !isSendable(template.status) ||
    !template.serviceTemplateId
  )
    throw fail(
      "templateNotApproved",
      "Elegí una plantilla de envío aprobada por WhatsApp."
    )
  const refusal = consentReason(
    await phoneConsent(row.contactId),
    template.category
  )
  if (refusal === "optedOut")
    throw fail("optedOut", "Ese teléfono se dio de baja de los mensajes.")
  if (refusal === "noConsent")
    throw fail(
      "noConsent",
      "Esa plantilla es de promociones y este teléfono no aceptó recibirlas: elegí una de servicio."
    )
  const clubValues = await loadBroadcastClub(clubId)
  const { variables } = toMetaBody(template.body)
  assertClubValues(variables, clubValues)
  const name =
    (row.customerId
      ? (await requireOrganizationCustomer(row.customerId)).fullName
      : row.contactName) || "cliente"
  const values = broadcastValues(clubValues, name)
  try {
    await service.sendBatch(organizationScope(), {
      senderId: row.senderId,
      templateId: template.serviceTemplateId,
      recipients: [
        {
          to: row.contactId,
          variables: variables.map((v) => values[v] ?? ""),
          metadata: staffMetadata(row, clubId),
          idempotencyKey: `staff-template:${input.key}`,
        },
      ],
    })
  } catch (error) {
    if (error instanceof service.ServiceError)
      throw fail(
        "refused",
        `El servicio de mensajes rechazó la plantilla: ${error.message}`
      )
    throw error
  }
  await recordStaffMessage(
    row,
    clubId,
    userId,
    renderTemplate(template.body, values)
  )
}
