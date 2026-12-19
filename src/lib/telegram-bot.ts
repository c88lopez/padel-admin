import { optKeyword } from "@/lib/opt-keywords"
import type { WhatsappConsent } from "@/lib/communications"

// What the organization's Telegram bot does with a customer's message before
// the inbox exists: link the chat to customers (by their personal link or a
// shared phone) and record promotions consent. Everything else from a linked
// chat waits for the inbox (step 5). Pure; unit-tested. See "Telegram: a
// second channel" in the workspace's communications.plan.md.

export interface BotMessage {
  kind: string
  body: string
  buttonPayload: string | null
}

export const CONSENT_PAYLOADS = {
  yes: "consent:yes",
  no: "consent:no",
} as const

export type BotAction =
  // /start <token>: the customer's personal link.
  | { type: "link"; token: string }
  // /start again from a linked chat.
  | { type: "alreadyLinked" }
  // A chat the bot doesn't know: ask for the phone.
  | { type: "askPhone" }
  // The customer shared their own phone.
  | { type: "phone"; digits: string }
  // Sí / No after linking, or BAJA / ALTA. "No" leaves service messages on:
  // it only declines promotions.
  | { type: "consent"; consent: WhatsappConsent; answer: ConsentAnswer }
  // For the inbox.
  | { type: "none" }

export type ConsentAnswer = "yes" | "no" | "optOut" | "optIn"

export function botAction(message: BotMessage, linked: boolean): BotAction {
  if (message.kind === "contact") return { type: "phone", digits: message.body }
  if (message.kind === "button_reply") {
    if (message.buttonPayload === CONSENT_PAYLOADS.yes)
      return { type: "consent", consent: "opted_in", answer: "yes" }
    if (message.buttonPayload === CONSENT_PAYLOADS.no)
      return { type: "consent", consent: "unknown", answer: "no" }
    return linked ? { type: "none" } : { type: "askPhone" }
  }
  if (message.kind === "text") {
    const start = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/.exec(message.body.trim())
    if (start) {
      if (start[1]) return { type: "link", token: start[1] }
      return linked ? { type: "alreadyLinked" } : { type: "askPhone" }
    }
    if (!linked) return { type: "askPhone" }
    const keyword = optKeyword(message.body)
    if (keyword === "opt_out")
      return { type: "consent", consent: "opted_out", answer: "optOut" }
    if (keyword === "opt_in")
      return { type: "consent", consent: "opted_in", answer: "optIn" }
    return { type: "none" }
  }
  return linked ? { type: "none" } : { type: "askPhone" }
}

const firstNames = (names: readonly string[]) =>
  names.map((n) => n.trim().split(/\s+/)[0]).filter(Boolean)

function joinNames(names: readonly string[]): string {
  const first = firstNames(names)
  if (first.length <= 1) return first[0] ?? ""
  return `${first.slice(0, -1).join(", ")} y ${first.at(-1)}`
}

export const SHARE_PHONE_LABEL = "Compartir mi teléfono"

/** What the bot answers, in Spanish. */
export const botTexts = {
  linked: (organization: string, names: readonly string[]) =>
    `¡Hola, ${joinNames(names)}! Listo: desde ahora ${organization} te escribe por acá.`,
  askConsent: (organization: string) =>
    `¿Querés recibir también las promociones de ${organization}?`,
  consentButtons: [
    { label: "Sí, quiero", payload: CONSENT_PAYLOADS.yes },
    { label: "No, gracias", payload: CONSENT_PAYLOADS.no },
  ],
  alreadyLinked: (organization: string) =>
    `Ya estás conectado con ${organization}: te escribimos por acá.`,
  askPhone: (organization: string) =>
    `¡Hola! Soy el bot de ${organization}. Para saber quién sos, compartí tu teléfono con el botón de abajo.`,
  badLink: (organization: string) =>
    `Ese link ya no sirve. Compartí tu teléfono con el botón de abajo y te buscamos en ${organization}.`,
  phoneUnknown: (organization: string) =>
    `No encontramos ese teléfono en ${organization}. Pedile al club tu link de Telegram.`,
  consent: (answer: ConsentAnswer) =>
    ({
      yes: "¡Listo! Vas a recibir también las promociones. Para dejar de recibir mensajes, escribí BAJA.",
      no: "Listo, no te mandamos promociones: solo lo de tus reservas y clases. Si cambiás de idea, escribí ALTA.",
      optOut:
        "Listo, no te vamos a escribir más por acá. Escribí ALTA si querés volver a recibir mensajes.",
      optIn:
        "¡Listo! Vas a recibir nuestros mensajes y promociones. Para dejar de recibirlos, escribí BAJA.",
    })[answer],
}

/**
 * The chat's consent after an answer. "No, gracias" declines promotions but
 * never undoes a BAJA: an old button pressed later can't turn messages back
 * on.
 */
export function nextConsent(
  current: WhatsappConsent,
  answer: ConsentAnswer
): WhatsappConsent {
  if (answer === "yes" || answer === "optIn") return "opted_in"
  if (answer === "optOut") return "opted_out"
  return current === "opted_out" ? "opted_out" : "unknown"
}
