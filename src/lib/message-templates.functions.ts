import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCommunications } from "@/lib/communication-settings.server"
import {
  TEMPLATE_BODY_MAX_LENGTH,
  TEMPLATE_CATEGORIES,
  TEMPLATE_NAME_MAX_LENGTH,
} from "@/lib/message-templates"
import {
  createMessageTemplateRecord,
  deleteMessageTemplateRecord,
  listMessageTemplateRecords,
  refreshMessageTemplateStatus,
  submitMessageTemplateRecord,
  updateMessageTemplateRecord,
} from "@/lib/message-templates.server"

export type { MessageTemplateRecord } from "@/lib/message-templates.server"

// The organization's WhatsApp templates (Comunicaciones → Plantillas).

const templateInput = z.object({
  name: z.string().trim().min(1).max(TEMPLATE_NAME_MAX_LENGTH),
  category: z.enum(TEMPLATE_CATEGORIES),
  body: z.string().trim().min(1).max(TEMPLATE_BODY_MAX_LENGTH),
})

export const listMessageTemplates = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCommunications()
    return listMessageTemplateRecords()
  }
)

export const createMessageTemplate = createServerFn({ method: "POST" })
  .validator((data: unknown) => templateInput.parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return createMessageTemplateRecord(data)
  })

export const updateMessageTemplate = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    templateInput.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data: { id, ...input } }) => {
    await requireCommunications()
    return updateMessageTemplateRecord(id, input)
  })

export const deleteMessageTemplate = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return deleteMessageTemplateRecord(data.id)
  })

const byId = (data: unknown) => z.object({ id: z.string().min(1) }).parse(data)

// Enviar a revisión: hands a draft to Meta's review, through the service.
export const submitMessageTemplate = createServerFn({ method: "POST" })
  .validator(byId)
  .handler(async ({ data }) => {
    await requireCommunications()
    return submitMessageTemplateRecord(data.id)
  })

// Actualizar estado: asks the service for Meta's verdict now, instead of
// waiting for its event.
export const refreshMessageTemplate = createServerFn({ method: "POST" })
  .validator(byId)
  .handler(async ({ data }) => {
    await requireCommunications()
    return refreshMessageTemplateStatus(data.id)
  })
