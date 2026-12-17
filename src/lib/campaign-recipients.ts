/**
 * Who a broadcast reaches: the customers picked, directly or through their
 * groups, minus those WhatsApp can't or mustn't reach. Pure, so the preview
 * and the send agree. See communications.plan.md at the workspace root.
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
}

export const SKIP_REASONS = [
  "noPhone",
  "optedOut",
  "noConsent",
  "samePhone",
] as const
export type SkipReason = (typeof SKIP_REASONS)[number]

export const SKIP_LABELS: Record<SkipReason, string> = {
  noPhone: "Sin un teléfono válido",
  optedOut: "Se dio de baja",
  noConsent: "No aceptó promociones",
  samePhone: "Comparte el teléfono con otro destinatario",
}

export interface CampaignRecipient extends CampaignCandidate {
  // The digits the message goes to.
  to: string
}

export interface RecipientPlan {
  recipients: CampaignRecipient[]
  skipped: { customerId: string; name: string; reason: SkipReason }[]
}

function skipReason(
  candidate: CampaignCandidate,
  category: TemplateCategory
): SkipReason | null {
  if (!candidate.whatsapp) return "noPhone"
  if (!receivesServiceMessages(candidate.consent)) return "optedOut"
  if (category === "marketing" && !receivesMarketing(candidate.consent))
    return "noConsent"
  return null
}

/**
 * Splits the candidates into who gets the message and who doesn't, and why.
 * A customer picked twice counts once. Promotions need the phone's consent;
 * every message skips phones that opted out. A family's shared phone gets
 * one message, addressed to the first of them.
 */
export function planRecipients(
  candidates: readonly CampaignCandidate[],
  category: TemplateCategory
): RecipientPlan {
  const plan: RecipientPlan = { recipients: [], skipped: [] }
  const seenCustomers = new Set<string>()
  const seenPhones = new Set<string>()
  for (const candidate of candidates) {
    if (seenCustomers.has(candidate.customerId)) continue
    seenCustomers.add(candidate.customerId)
    const to = candidate.whatsapp
    const reason =
      skipReason(candidate, category) ??
      (to && seenPhones.has(to) ? "samePhone" : null)
    if (reason || !to) {
      plan.skipped.push({
        customerId: candidate.customerId,
        name: candidate.name,
        reason: reason ?? "noPhone",
      })
      continue
    }
    seenPhones.add(to)
    plan.recipients.push({ ...candidate, to })
  }
  return plan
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

// What a broadcast's variables are filled with: the recipient's name and the
// sending club's profile.
export function broadcastValues(
  club: BroadcastClub,
  customerName: string
): Partial<Record<TemplateVariable, string>> {
  return {
    cliente: customerName.trim(),
    club: club.name.trim(),
    direccion: club.address.trim(),
    telefono_club: club.phone.trim(),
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
