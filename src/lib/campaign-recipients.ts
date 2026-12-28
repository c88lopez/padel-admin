/**
 * Who a broadcast reaches, and on which channel: the customers picked,
 * directly or through their groups, minus those who can't or mustn't be
 * reached. One channel per customer: Telegram when their chat is linked,
 * otherwise WhatsApp. Pure, so the preview and the send agree. See
 * communications.plan.md at the workspace root.
 */
import {
  receivesMarketing,
  receivesServiceMessages,
} from "@/lib/communications"
import type { WhatsappConsent } from "@/lib/communications"
import type {
  TemplateCategory,
  TemplateVariable,
} from "@/lib/message-templates"

// A broadcast goes to at most this many people (the service's batch limit).
export const MAX_CAMPAIGN_RECIPIENTS = 1000

export interface CampaignCandidate {
  customerId: string
  name: string
  phone: string
  // The phone as WhatsApp knows it (whatsapp-numbers.ts, on the server), or
  // null when it isn't a valid number.
  whatsapp: string | null
  // The phone's consent (whatsapp_contact), "unknown" without a row.
  consent: WhatsappConsent
  // Their linked Telegram chat and its consent, or null.
  telegram: { chatId: string; consent: WhatsappConsent } | null
}

export type Channel = "whatsapp" | "telegram"

// Whether the organization can send the template on WhatsApp: a number and Meta's
// approval. Telegram needs neither.
export type WhatsappAvailability = "ok" | "noNumber" | "notApproved"

export const SKIP_REASONS = [
  "noPhone",
  "optedOut",
  "noConsent",
  "samePhone",
  "noNumber",
  "notApproved",
] as const
export type SkipReason = (typeof SKIP_REASONS)[number]

export const SKIP_LABELS: Record<SkipReason, string> = {
  noPhone: "Sin un teléfono válido ni Telegram",
  optedOut: "Se dio de baja",
  noConsent: "No aceptó promociones",
  samePhone: "Comparte el teléfono o el chat con otro destinatario",
  noNumber: "Sin Telegram, y la organización no tiene número de WhatsApp",
  notApproved: "Sin Telegram, y WhatsApp todavía no aprobó la plantilla",
}

export interface CampaignRecipient extends CampaignCandidate {
  channel: Channel
  // The WhatsApp digits or the Telegram chat the message goes to.
  to: string
}

export interface RecipientPlan {
  recipients: CampaignRecipient[]
  skipped: { customerId: string; name: string; reason: SkipReason }[]
}

/** Why a phone or chat with this consent can't get a template, if it can't. */
export function consentReason(
  consent: WhatsappConsent,
  category: TemplateCategory
): SkipReason | null {
  if (!receivesServiceMessages(consent)) return "optedOut"
  if (category === "marketing" && !receivesMarketing(consent))
    return "noConsent"
  return null
}

// The channel and address a candidate gets, or why they're skipped. A linked
// chat's answer stands: declining promotions on Telegram isn't undone by
// sending them on WhatsApp.
function route(
  candidate: CampaignCandidate,
  category: TemplateCategory,
  whatsapp: WhatsappAvailability
): { channel: Channel; to: string } | { reason: SkipReason } {
  if (candidate.telegram) {
    const reason = consentReason(candidate.telegram.consent, category)
    return reason
      ? { reason }
      : { channel: "telegram", to: candidate.telegram.chatId }
  }
  if (!candidate.whatsapp) return { reason: "noPhone" }
  if (whatsapp !== "ok") return { reason: whatsapp }
  const reason = consentReason(candidate.consent, category)
  return reason ? { reason } : { channel: "whatsapp", to: candidate.whatsapp }
}

/**
 * Splits the candidates into who gets the message, on which channel, and who
 * doesn't, and why. A customer picked twice counts once. Promotions need
 * consent (the chat's on Telegram, the phone's on WhatsApp); every message
 * skips those who opted out. A family's shared phone or chat gets one
 * message, addressed to the first of them.
 */
export function planRecipients(
  candidates: readonly CampaignCandidate[],
  category: TemplateCategory,
  whatsapp: WhatsappAvailability = "ok"
): RecipientPlan {
  const plan: RecipientPlan = { recipients: [], skipped: [] }
  const seenCustomers = new Set<string>()
  const seenAddresses = new Set<string>()
  for (const candidate of candidates) {
    if (seenCustomers.has(candidate.customerId)) continue
    seenCustomers.add(candidate.customerId)
    const routed = route(candidate, category, whatsapp)
    const address = "to" in routed ? `${routed.channel}:${routed.to}` : null
    const reason =
      "reason" in routed
        ? routed.reason
        : address && seenAddresses.has(address)
          ? "samePhone"
          : null
    if (reason || !("to" in routed) || !address) {
      plan.skipped.push({
        customerId: candidate.customerId,
        name: candidate.name,
        reason: reason ?? "noPhone",
      })
      continue
    }
    seenAddresses.add(address)
    plan.recipients.push({ ...candidate, ...routed })
  }
  return plan
}

/** How many recipients each channel has, for the preview. */
export function channelCounts(
  recipients: readonly Pick<CampaignRecipient, "channel">[]
): Record<Channel, number> {
  const counts = { whatsapp: 0, telegram: 0 }
  for (const { channel } of recipients) counts[channel]++
  return counts
}

/** How many were skipped for each reason, for the preview. */
export function skipCounts(
  skipped: RecipientPlan["skipped"]
): Partial<Record<SkipReason, number>> {
  const counts: Partial<Record<SkipReason, number>> = {}
  for (const { reason } of skipped) counts[reason] = (counts[reason] ?? 0) + 1
  return counts
}

export interface BroadcastClub {
  name: string
  address: string
  phone: string
}

// What a broadcast's variables are filled with: the recipient's name and, for
// a template about a club, its profile.
export function broadcastValues(
  club: BroadcastClub | null,
  customerName: string
): Partial<Record<TemplateVariable, string>> {
  return {
    cliente: customerName.trim(),
    ...(club
      ? {
          club: club.name.trim(),
          direccion: club.address.trim(),
          telefono_club: club.phone.trim(),
        }
      : {}),
  }
}

/**
 * The club variables a template uses that the club's profile leaves empty:
 * Meta refuses a message with an empty parameter.
 */
export function missingClubValues(
  variables: readonly TemplateVariable[],
  club: BroadcastClub
): TemplateVariable[] {
  const values = broadcastValues(club, "-")
  return variables.filter((name) => !values[name])
}
