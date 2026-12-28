/**
 * Communications: the settings' shape, limits and defaults, and the consent
 * rules. Pure, so client and server share it. They belong to the
 * organization, which turns them on in Settings → Organización and sets them
 * up in Comunicaciones → Ajustes; only the FAQ also has a part per club. See
 * communications.plan.md at the workspace root.
 */

export const REMINDER_HOURS = { min: 1, max: 72, default: 24 } as const
export const BOT_DAILY_LIMIT = { min: 1, max: 5000, default: 500 } as const
export const FAQ_MAX_LENGTH = 4000

// The countries a phone saved without a country code can be read in (the
// organization's choice), with their names in Spanish.
export const PHONE_COUNTRIES = [
  { code: "AR", name: "Argentina" },
  { code: "BO", name: "Bolivia" },
  { code: "BR", name: "Brasil" },
  { code: "CL", name: "Chile" },
  { code: "CO", name: "Colombia" },
  { code: "ES", name: "España" },
  { code: "US", name: "Estados Unidos" },
  { code: "MX", name: "México" },
  { code: "PY", name: "Paraguay" },
  { code: "PE", name: "Perú" },
  { code: "UY", name: "Uruguay" },
] as const
export type PhoneCountry = (typeof PHONE_COUNTRIES)[number]["code"]
export const PHONE_COUNTRY_CODES = PHONE_COUNTRIES.map((c) => c.code) as [
  PhoneCountry,
  ...PhoneCountry[],
]

export interface OrganizationCommunications {
  enabled: boolean
  // How customers' phones without a country code are read.
  defaultCountry: PhoneCountry
  // What the assistant knows for every club: general rules, policies.
  faq: string
  botEnabled: boolean
  botDailyLimit: number
  // Whether the assistant books by itself once the customer accepts.
  botCanBook: boolean
  remindersEnabled: boolean
  reminderHoursBefore: number
}

export const DEFAULT_ORGANIZATION_COMMUNICATIONS: OrganizationCommunications = {
  enabled: false,
  defaultCountry: "AR",
  faq: "",
  botEnabled: true,
  botDailyLimit: BOT_DAILY_LIMIT.default,
  botCanBook: false,
  remindersEnabled: true,
  reminderHoursBefore: REMINDER_HOURS.default,
}

/** A WhatsApp number as the app shows it and sends from it. */
export interface SenderSummary {
  id: string
  displayPhone: string
  label: string
  // The club whose own number it is, or null when it's for every club.
  clubId: string | null
  clubName: string | null
}

/** The number a club writes from: its own, else the one for every club. */
export function clubSender<T extends Pick<SenderSummary, "clubId">>(
  senders: readonly T[],
  clubId: string
): T | null {
  return (
    senders.find((s) => s.clubId === clubId) ??
    senders.find((s) => s.clubId === null) ??
    null
  )
}

/**
 * The number a broadcast goes out from: the only one, the club's when it's
 * about a club, else the one picked or, with none picked, the one for every
 * club. Null when it has to be picked (or there's none).
 */
export function broadcastSender<T extends Pick<SenderSummary, "id" | "clubId">>(
  senders: readonly T[],
  { clubId, senderId }: { clubId: string | null; senderId: string | null }
): T | null {
  if (senders.length <= 1) return senders.at(0) ?? null
  const ofClub = clubId ? clubSender(senders, clubId) : null
  if (ofClub) return ofClub
  return (
    senders.find((s) => (senderId ? s.id === senderId : s.clubId === null)) ??
    null
  )
}

/** "+54 9 11 5555 0000 · X4": a number and whose it is. */
export function senderLabel(sender: SenderSummary): string {
  return `${sender.displayPhone} · ${sender.clubName ?? "Todos los clubes"}`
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

/**
 * A phone's consent when it's kept under several keys (the international
 * digits a reply comes from, and the digits typed on each customer): the
 * latest decision stands; no row at all is "unknown".
 */
export function latestConsent(
  rows: { consent: WhatsappConsent; consentChangedAt: Date }[]
): WhatsappConsent {
  return rows.reduce<{ consent: WhatsappConsent; at: number }>(
    (latest, row) =>
      row.consentChangedAt.getTime() > latest.at
        ? { consent: row.consent, at: row.consentChangedAt.getTime() }
        : latest,
    { consent: "unknown", at: -Infinity }
  ).consent
}

/** Service messages (reminders) go to every phone that didn't opt out. */
export function receivesServiceMessages(consent: WhatsappConsent): boolean {
  return consent !== "opted_out"
}
