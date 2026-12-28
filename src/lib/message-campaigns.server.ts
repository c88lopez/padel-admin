import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { withClubScope } from "@/db/tenant"
import {
  club as clubTable,
  customer,
  customerGroup,
  customerGroupMember,
  messageCampaign,
  user,
  whatsappContact,
} from "@/db/schema"
import { getAppSettingsRecord } from "@/lib/app-settings.server"
import {
  broadcastValues,
  channelCounts,
  MAX_CAMPAIGN_RECIPIENTS,
  missingClubValues,
  planRecipients,
  skipCounts,
} from "@/lib/campaign-recipients"
import type {
  BroadcastClub,
  CampaignCandidate,
  CampaignRecipient,
  Channel,
  WhatsappAvailability,
  RecipientPlan,
  SkipReason,
} from "@/lib/campaign-recipients"
import { getClubRecord } from "@/lib/clubs.server"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { whatsappNumber } from "@/lib/whatsapp-numbers"
import { broadcastSender } from "@/lib/communications"
import type { SenderSummary, WhatsappConsent } from "@/lib/communications"
import * as service from "@/lib/communications-service.server"
import { AppError } from "@/lib/errors"
import { deliveryCounts } from "@/lib/message-log"
import type { DeliveryCounts } from "@/lib/message-log"
import {
  isSendable,
  renderTemplate,
  toMetaBody,
  usesClubDetails,
  VARIABLE_EXAMPLES,
  VARIABLE_LABELS,
} from "@/lib/message-templates"
import { requireOrganizationTemplate } from "@/lib/message-templates.server"
import { requireActiveClub } from "@/lib/organization-clubs.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { listSenders } from "@/lib/whatsapp-senders.server"
import { noteOutboundClub } from "@/lib/conversation-club.server"
import { estimateCost } from "@/lib/whatsapp-pricing"
import type { CostEstimate } from "@/lib/whatsapp-pricing"
import type { TemplateCategory } from "@/lib/message-templates"
import { getTelegramBot, telegramContactsOf } from "@/lib/telegram.server"
import type { BotRecord } from "@/lib/telegram.server"

// Broadcasts (Comunicaciones → Envíos), no auth: one approved template from
// one of the organization's numbers and its bot to the customers picked, directly or
// through groups. The campaign row records it; the messages and their
// delivery live in the communications service, tagged with the campaign's id.

export interface CampaignRequest {
  templateId: string
  groupIds: string[]
  customerIds: string[]
  // Whose details fill the template, when it uses a club's.
  clubId?: string | null
  // The WhatsApp number picked, when its club doesn't say which.
  senderId?: string | null
}

export interface CampaignPreview {
  templateName: string
  // The WhatsApp number it goes out from and the bot; at least one.
  sender: SenderSummary | null
  telegramBot: string | null
  channels: Record<Channel, number>
  // The template's text for the first recipient (or the examples).
  preview: string
  recipientCount: number
  skipped: { customerId: string; name: string; reason: SkipReason }[]
  skipCounts: Partial<Record<SkipReason, number>>
  maxRecipients: number
  category: TemplateCategory
  // What Meta charges for the messages, at its list rates.
  cost: CostEstimate
}

export interface CampaignRecord {
  id: string
  templateName: string
  recipientCount: number
  skippedCount: number
  // The club it was about, when its template used a club's details.
  clubName: string | null
  createdByName: string | null
  createdAt: Date
}

/** The customers as recipients: phone, consent and linked chat. */
export async function loadCandidates(
  groupIds: string[],
  customerIds: string[]
): Promise<CampaignCandidate[]> {
  if (groupIds.length === 0 && customerIds.length === 0) return []
  const organizationId = organizationScope()
  const picked = []
  if (customerIds.length > 0) picked.push(inArray(customer.id, customerIds))
  if (groupIds.length > 0)
    picked.push(
      inArray(
        customer.id,
        db
          .select({ id: customerGroupMember.customerId })
          .from(customerGroupMember)
          .innerJoin(
            customerGroup,
            eq(customerGroup.id, customerGroupMember.groupId)
          )
          .where(
            and(
              eq(customerGroup.organizationId, organizationId),
              inArray(customerGroupMember.groupId, groupIds)
            )
          )
      )
    )
  const rows = await db
    .select({
      customerId: customer.id,
      name: customer.fullName,
      phone: customer.phone,
      consent: sql<WhatsappConsent>`coalesce(${whatsappContact.consent}, 'unknown')`,
    })
    .from(customer)
    .leftJoin(
      whatsappContact,
      and(
        eq(whatsappContact.organizationId, customer.organizationId),
        eq(whatsappContact.phoneKey, customer.phoneKey)
      )
    )
    .where(and(eq(customer.organizationId, organizationId), or(...picked)))
    .orderBy(asc(customer.fullName), asc(customer.id))
  const { defaultCountry } = await getOrganizationCommunicationsRecord()
  const chats = await telegramContactsOf(rows.map((r) => r.customerId))
  return rows.map((row) => ({
    ...row,
    whatsapp: whatsappNumber(row.phone, defaultCountry),
    telegram: chats.get(row.customerId) ?? null,
  }))
}

const fail = (code: string, message: string) =>
  new AppError(`errors.campaign.${code}`, message)

/** What a template's club variables are filled with: the club's profile. */
export async function loadBroadcastClub(
  clubId: string
): Promise<BroadcastClub> {
  const clubRecord = await getClubRecord(clubId)
  const { general } = await withClubScope(clubId, () =>
    getAppSettingsRecord(clubId)
  )
  return {
    name: clubRecord?.name ?? "",
    address: general.address,
    phone: general.phone,
  }
}

/** Meta refuses a message with an empty parameter: say which to fill in. */
function assertClubValues(
  variables: ReturnType<typeof toMetaBody>["variables"],
  club: BroadcastClub
): void {
  const missing = missingClubValues(variables, club)
  if (missing.length > 0)
    throw fail(
      "missingClubValues",
      `La plantilla usa datos que el club no tiene cargados: ${missing
        .map((name) => VARIABLE_LABELS[name])
        .join(", ")}. Complétalos en Configuración → General.`
    )
}

export interface TemplateClub extends BroadcastClub {
  id: string
}

/**
 * The club a template's text is about, with the details that fill it, or
 * null when the text uses none (whatever club was picked).
 */
export async function loadTemplateClub(
  body: string,
  clubId: string | null | undefined
): Promise<TemplateClub | null> {
  if (!usesClubDetails(body)) return null
  if (!clubId)
    throw fail(
      "clubRequired",
      "La plantilla usa datos de un club: elegí de cuál."
    )
  await requireActiveClub(clubId)
  const details = await loadBroadcastClub(clubId)
  assertClubValues(toMetaBody(body).variables, details)
  return { id: clubId, ...details }
}

interface CampaignPlan {
  template: Awaited<ReturnType<typeof requireOrganizationTemplate>>
  sender: SenderSummary | null
  bot: BotRecord | null
  club: TemplateClub | null
  variables: ReturnType<typeof toMetaBody>["variables"]
  plan: RecipientPlan
}

async function planCampaign(request: CampaignRequest): Promise<CampaignPlan> {
  const template = await requireOrganizationTemplate(request.templateId)
  if (template.purpose !== "broadcast")
    throw fail("notBroadcast", "Esa plantilla no es para envíos.")

  const senders = await listSenders()
  const bot = await getTelegramBot()
  if (senders.length === 0 && !bot)
    throw fail(
      "noSender",
      "La organización todavía no tiene un número de WhatsApp ni un bot de Telegram."
    )
  const club = await loadTemplateClub(template.body, request.clubId)
  const sender = broadcastSender(senders, {
    clubId: club?.id ?? null,
    senderId: request.senderId ?? null,
  })
  if (senders.length > 0 && !sender)
    throw fail("senderRequired", "Elegí desde qué número de WhatsApp sale.")
  // Telegram sends the text as it is: only WhatsApp waits for Meta.
  const whatsapp: WhatsappAvailability = !sender
    ? "noNumber"
    : isSendable(template.status) && template.serviceTemplateId
      ? "ok"
      : "notApproved"

  const { variables } = toMetaBody(template.body)

  const plan = planRecipients(
    await loadCandidates(request.groupIds, request.customerIds),
    template.category,
    whatsapp
  )
  return {
    template,
    sender,
    bot,
    club,
    variables,
    plan,
  }
}

export async function previewCampaign(
  request: CampaignRequest
): Promise<CampaignPreview> {
  const { template, sender, bot, club, plan } = await planCampaign(request)
  const first = plan.recipients.at(0)
  return {
    templateName: template.name,
    sender,
    telegramBot: bot?.username ?? null,
    channels: channelCounts(plan.recipients),
    preview: renderTemplate(
      template.body,
      broadcastValues(club, first?.name ?? VARIABLE_EXAMPLES.cliente)
    ),
    recipientCount: plan.recipients.length,
    skipped: plan.skipped,
    skipCounts: skipCounts(plan.skipped),
    maxRecipients: MAX_CAMPAIGN_RECIPIENTS,
    category: template.category,
    // Telegram is free.
    cost: estimateCost(
      plan.recipients
        .filter((r) => r.channel === "whatsapp")
        .map((r) => ({ whatsapp: r.to })),
      template.category
    ),
  }
}

/**
 * Sends a broadcast. The id comes from the browser, once per send dialog, and
 * every message's idempotency key derives from it, so submitting twice (or
 * retrying after a lost answer) sends nobody a second message. The campaign
 * is saved in the same transaction as the call to the service: if the
 * service refuses, nothing is recorded.
 */
export async function sendCampaignRecord(
  campaignId: string,
  userId: string,
  request: CampaignRequest
): Promise<{ recipientCount: number; skippedCount: number }> {
  const organizationId = organizationScope()
  const { template, sender, bot, club, variables, plan } =
    await planCampaign(request)
  if (plan.recipients.length === 0)
    throw fail("noRecipients", "Nadie de los elegidos puede recibir el envío.")
  if (plan.recipients.length > MAX_CAMPAIGN_RECIPIENTS)
    throw fail(
      "tooManyRecipients",
      `Un envío llega a ${MAX_CAMPAIGN_RECIPIENTS} personas como máximo.`
    )

  await db.transaction(async (tx) => {
    await tx
      .insert(messageCampaign)
      .values({
        id: campaignId,
        organizationId,
        clubId: club?.id ?? null,
        templateId: template.id,
        templateName: template.name,
        senderId: sender?.id ?? bot?.id ?? "",
        recipientCount: plan.recipients.length,
        skippedCount: plan.skipped.length,
        createdByUserId: userId,
      })
      .onConflictDoNothing()
    const metadata = (recipient: CampaignRecipient) => ({
      purpose: "broadcast",
      ...(club ? { clubId: club.id } : {}),
      customerId: recipient.customerId,
      campaignId,
      campaignName: template.name,
      ...(recipient.channel === "telegram"
        ? { channel: "telegram", chatId: recipient.to }
        : {}),
    })
    const onWhatsapp = plan.recipients.filter((r) => r.channel === "whatsapp")
    const onTelegram = plan.recipients.filter((r) => r.channel === "telegram")
    try {
      if (onWhatsapp.length > 0 && sender && template.serviceTemplateId)
        await service.sendBatch(organizationId, {
          senderId: sender.id,
          templateId: template.serviceTemplateId,
          recipients: onWhatsapp.map((recipient) => {
            const values = broadcastValues(club, recipient.name)
            return {
              to: recipient.to,
              variables: variables.map((name) => values[name] ?? ""),
              metadata: metadata(recipient),
              idempotencyKey: `campaign:${campaignId}:${recipient.to}`,
            }
          }),
        })
      if (onTelegram.length > 0 && bot)
        await service.sendTelegramBatch(organizationId, {
          senderId: bot.id,
          recipients: onTelegram.map((recipient) => ({
            to: recipient.to,
            text: renderTemplate(
              template.body,
              broadcastValues(club, recipient.name)
            ),
            metadata: metadata(recipient),
            idempotencyKey: `campaign:${campaignId}:telegram:${recipient.to}`,
          })),
        })
    } catch (error) {
      if (error instanceof service.ServiceError)
        throw fail(
          "refused",
          `El servicio de mensajes rechazó el envío: ${error.message}`
        )
      throw error
    }
  })
  // Answers to it are about the club it was about.
  if (club && sender)
    await noteOutboundClub(
      "whatsapp",
      sender.id,
      plan.recipients.filter((r) => r.channel === "whatsapp").map((r) => r.to),
      club.id
    )
  if (club && bot)
    await noteOutboundClub(
      "telegram",
      bot.id,
      plan.recipients.filter((r) => r.channel === "telegram").map((r) => r.to),
      club.id
    )
  return {
    recipientCount: plan.recipients.length,
    skippedCount: plan.skipped.length,
  }
}

export async function listCampaignRecords(): Promise<CampaignRecord[]> {
  return db
    .select({
      id: messageCampaign.id,
      templateName: messageCampaign.templateName,
      recipientCount: messageCampaign.recipientCount,
      skippedCount: messageCampaign.skippedCount,
      clubName: clubTable.name,
      createdByName: user.name,
      createdAt: messageCampaign.createdAt,
    })
    .from(messageCampaign)
    .leftJoin(user, eq(user.id, messageCampaign.createdByUserId))
    .leftJoin(clubTable, eq(clubTable.id, messageCampaign.clubId))
    .where(eq(messageCampaign.organizationId, organizationScope()))
    .orderBy(desc(messageCampaign.createdAt))
    .limit(200)
}

// Pages of the service's log a delivery count reads: a campaign has at most
// MAX_CAMPAIGN_RECIPIENTS messages.
const PAGE_SIZE = 200

/** How a campaign's messages are doing, read from the service. */
export async function campaignDeliveryCounts(
  campaignId: string
): Promise<DeliveryCounts> {
  const found = await db
    .select({ id: messageCampaign.id })
    .from(messageCampaign)
    .where(
      and(
        eq(messageCampaign.id, campaignId),
        eq(messageCampaign.organizationId, organizationScope())
      )
    )
  if (found.length === 0) throw fail("notFound", "Ese envío ya no existe.")

  const statuses: service.ServiceMessageStatus[] = []
  let cursor: string | undefined
  for (let page = 0; page <= MAX_CAMPAIGN_RECIPIENTS / PAGE_SIZE; page++) {
    const result = await service.listMessages(organizationScope(), {
      metadata: { campaignId },
      cursor,
      limit: PAGE_SIZE,
    })
    statuses.push(...result.messages.map((m) => m.status))
    if (!result.nextCursor) break
    cursor = result.nextCursor
  }
  return deliveryCounts(statuses)
}
