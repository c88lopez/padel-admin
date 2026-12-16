/**
 * WhatsApp communications: the settings' shape, limits and defaults, the
 * on/off rules and the consent rules. Pure, so client and server share it.
 * The organization turns the module on (Settings → Organización), then each
 * club (Comunicaciones → Ajustes); a club's messages go out only when both are
 * on. See communications.plan.md at the workspace root.
 */

export const REMINDER_HOURS = { min: 1, max: 72, default: 24 } as const
export const BOT_DAILY_LIMIT = { min: 1, max: 5000, default: 500 } as const
export const FAQ_MAX_LENGTH = 4000

export interface OrganizationCommunications {
  enabled: boolean
  // What the assistant knows for every club: general rules, policies.
  faq: string
}

export interface ClubCommunications {
  enabled: boolean
  botEnabled: boolean
  // The club's own answers: prices, schedules, how to get there.
  faq: string
  remindersEnabled: boolean
  reminderHoursBefore: number
  botDailyLimit: number
}

export const DEFAULT_ORGANIZATION_COMMUNICATIONS: OrganizationCommunications = {
  enabled: false,
  faq: "",
}

export const DEFAULT_CLUB_COMMUNICATIONS: ClubCommunications = {
  enabled: false,
  botEnabled: true,
  faq: "",
  remindersEnabled: true,
  reminderHoursBefore: REMINDER_HOURS.default,
  botDailyLimit: BOT_DAILY_LIMIT.default,
}

/** True when the club's messages, assistant and reminders may run. */
export function communicationsActive(
  organization: Pick<OrganizationCommunications, "enabled">,
  club: Pick<ClubCommunications, "enabled">
): boolean {
  return organization.enabled && club.enabled
}

// Consent belongs to a phone, not a customer: a family can share one, and a
// "BAJA" reply comes from a number.
export const WHATSAPP_CONSENTS = ["unknown", "opted_in", "opted_out"] as const
export type WhatsappConsent = (typeof WHATSAPP_CONSENTS)[number]

// Who set a phone's consent last: the customer, by replying, or a staff user.
export const CONSENT_SOURCES = ["customer", "staff"] as const
export type ConsentSource = (typeof CONSENT_SOURCES)[number]

export const CONSENT_LABELS: Record<WhatsappConsent, string> = {
  unknown: "Sin respuesta",
  opted_in: "Acepta promociones",
  opted_out: "Dado de baja",
}

/** Promotions go only to phones that said yes. */
export function receivesMarketing(consent: WhatsappConsent): boolean {
  return consent === "opted_in"
}

/** Service messages (reminders) go to every phone that didn't opt out. */
export function receivesServiceMessages(consent: WhatsappConsent): boolean {
  return consent !== "opted_out"
}
