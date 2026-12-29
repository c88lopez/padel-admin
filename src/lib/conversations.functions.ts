import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { startAssistantOnHandBack } from "@/lib/ai/customer-assistant.server"
import { requireSession } from "@/lib/auth.server"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { requireCommunications } from "@/lib/communications-access.server"
import { REPLY_MAX_LENGTH } from "@/lib/conversations"
import { can } from "@/lib/permissions"
import {
  conversationAttentionRecord,
  getConversationRecord,
  linkConversationCustomer,
  listConversationRecords,
  markConversationHandled,
  contactsThisWeekRecord,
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
  ContactsThisWeek,
} from "@/lib/conversations.server"

// The organization's inbox (Comunicaciones → Conversaciones): Owner and Admin.

const id = z.string().min(1)
const sendKey = z.uuid()

export const listConversations = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCommunications()
    return listConversationRecords()
  }
)

const NO_ATTENTION = { count: 0, latest: [] }

// Whether the user has an inbox: the permission, and the module on.
async function hasInbox(): Promise<boolean> {
  const session = await requireSession()
  if (!can(session.user.role, "communications:manage")) return false
  return (await getOrganizationCommunicationsRecord()).enabled
}

// For every staff page (the notifications menu and the sidebar), so it answers
// "nothing" instead of refusing whoever can't open the inbox.
export const getConversationAttention = createServerFn({
  method: "GET",
}).handler(async () => {
  if (!(await hasInbox())) return NO_ATTENTION
  return conversationAttentionRecord()
})

// For the dashboard, which every staff member opens: null without an inbox,
// and when the service doesn't answer.
export const getContactsThisWeek = createServerFn({ method: "GET" }).handler(
  async () => ((await hasInbox()) ? contactsThisWeekRecord() : null)
)

export const getConversation = createServerFn({ method: "GET" })
  .validator((data: unknown) =>
    z.object({ id, cursor: z.string().min(1).max(500).optional() }).parse(data)
  )
  .handler(async ({ data }) => {
    await requireCommunications()
    return getConversationRecord(data.id, data.cursor)
  })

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
    const { user } = await requireCommunications()
    await sendConversationReply(user.id, data.id, data)
  })

export const sendTemplateToConversation = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({ id, key: sendKey, templateId: id, clubId: id.nullish() })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const { user } = await requireCommunications()
    await sendConversationTemplate(user.id, data.id, data)
  })

export const setConversationTaken = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ id, takenOver: z.boolean() }).parse(data)
  )
  .handler(async ({ data }) => {
    const { user } = await requireCommunications()
    const row = await setConversationTakenOver(user.id, data.id, data.takenOver)
    if (row.takenOverAt && !data.takenOver) startAssistantOnHandBack(row)
  })

export const markConversationDone = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id }).parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    await markConversationHandled(data.id)
  })

export const linkConversation = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id, customerId: id }).parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    await linkConversationCustomer(data.id, data.customerId)
  })
