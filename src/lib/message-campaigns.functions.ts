import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireClubId } from "@/lib/auth.server"
import { requireCommunications } from "@/lib/communication-settings.server"
import { MAX_CAMPAIGN_RECIPIENTS } from "@/lib/campaign-recipients"
import {
  campaignDeliveryCounts,
  listCampaignRecords,
  previewCampaign as previewCampaignRecord,
  sendCampaignRecord,
} from "@/lib/message-campaigns.server"

export type {
  CampaignPreview,
  CampaignRecord,
} from "@/lib/message-campaigns.server"

// Broadcasts from the active club (Comunicaciones → Envíos).

const ids = z.array(z.string().min(1)).max(MAX_CAMPAIGN_RECIPIENTS)
const campaignRequest = z
  .object({
    templateId: z.string().min(1),
    groupIds: ids,
    customerIds: ids,
  })
  .refine((r) => r.groupIds.length + r.customerIds.length > 0, {
    message: "Elegí al menos un grupo o un cliente.",
  })

export const listCampaigns = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCommunications()
    return listCampaignRecords(await requireClubId("communications:manage"))
  }
)

export const previewCampaign = createServerFn({ method: "POST" })
  .validator((data: unknown) => campaignRequest.parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return previewCampaignRecord(
      await requireClubId("communications:manage"),
      data
    )
  })

export const sendCampaign = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ id: z.uuid() }).and(campaignRequest).parse(data)
  )
  .handler(async ({ data: { id, ...request } }) => {
    const session = await requireCommunications()
    return sendCampaignRecord(
      id,
      await requireClubId("communications:manage"),
      session.user.id,
      request
    )
  })

export const getCampaignDelivery = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return campaignDeliveryCounts(
      await requireClubId("communications:manage"),
      data.id
    )
  })
