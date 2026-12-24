import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { startAssistantOnHandBack } from "@/lib/ai/customer-assistant.server"
import { currentClubId, requireClubId, requireSession } from "@/lib/auth.server"
import {
  getOrganizationCommunicationsRecord,
  requireCommunications,
} from "@/lib/communication-settings.server"
import { REPLY_MAX_LENGTH } from "@/lib/conversations"
import { can } from "@/lib/permissions"
import {
  conversationAttentionRecord,
  getConversationRecord,
  linkConversationCustomer,
  listConversationRecords,
  markConversationHandled,
  setConversationTakenOver,
} from "@/lib/conversations.server"
import {
  sendConversationReply,
  sendConversationTemplate,
} from "@/lib/conversation-replies.server"

export type {
  AttentionItem,
  ConversationAttention,
  ConversationDetail,
  ConversationListItem,
} from "@/lib/conversations.server"

// The active club's inbox (Comunicaciones → Conversaciones): Owner and Admin.

const id = z.string().min(1)
const sendKey = z.uuid()

async function inboxScope() {
  const session = await requireCommunications()
  return {
    userId: session.user.id,
    clubId: await requireClubId("communications:manage"),
  }
}

export const listConversations = createServerFn({ method: "GET" }).handler(
  async () => listConversationRecords((await inboxScope()).clubId)
)

const NO_ATTENTION = { count: 0, latest: [] }

// For every staff page (the notifications menu and the sidebar), so it answers
// "nothing" instead of refusing whoever can't open the inbox.
export const getConversationAttention = createServerFn({
  method: "GET",
}).handler(async () => {
  const session = await requireSession()
  if (!can(session.user.role, "communications:manage")) return NO_ATTENTION
  if (!(await getOrganizationCommunicationsRecord()).enabled)
    return NO_ATTENTION
  return conversationAttentionRecord(await currentClubId())
})

export const getConversation = createServerFn({ method: "GET" })
  .validator((data: unknown) =>
    z.object({ id, cursor: z.string().min(1).max(500).optional() }).parse(data)
  )
  .handler(async ({ data }) =>
    getConversationRecord((await inboxScope()).clubId, data.id, data.cursor)
  )

export const replyToConversation = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        id,
        key: sendKey,
        text: z.string().trim().min(1).max(REPLY_MAX_LENGTH),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const { clubId, userId } = await inboxScope()
    await sendConversationReply(clubId, userId, data.id, data)
  })

export const sendTemplateToConversation = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ id, key: sendKey, templateId: id }).parse(data)
  )
  .handler(async ({ data }) => {
    const { clubId, userId } = await inboxScope()
    await sendConversationTemplate(clubId, userId, data.id, data)
  })

export const setConversationTaken = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ id, takenOver: z.boolean() }).parse(data)
  )
  .handler(async ({ data }) => {
    const { clubId, userId } = await inboxScope()
    const row = await setConversationTakenOver(
      clubId,
      userId,
      data.id,
      data.takenOver
    )
    if (row.takenOverAt && !data.takenOver) startAssistantOnHandBack(row)
  })

export const markConversationDone = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id }).parse(data))
  .handler(async ({ data }) => {
    await markConversationHandled((await inboxScope()).clubId, data.id)
  })

export const linkConversation = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id, customerId: id }).parse(data))
  .handler(async ({ data }) => {
    await linkConversationCustomer(
      (await inboxScope()).clubId,
      data.id,
      data.customerId
    )
  })
