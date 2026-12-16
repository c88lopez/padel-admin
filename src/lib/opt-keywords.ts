/**
 * Opt-out and opt-in keywords in WhatsApp replies. The whole message, once
 * normalized, must be the keyword: "no me quiero dar de baja" isn't an
 * opt-out. "cancelar" alone isn't one either, since it means cancelling a
 * booking.
 */

export type OptKeyword = "opt_out" | "opt_in"

const KEYWORDS: Record<string, OptKeyword> = {
  baja: "opt_out",
  "darme de baja": "opt_out",
  stop: "opt_out",
  "cancelar suscripcion": "opt_out",
  "no mas mensajes": "opt_out",
  alta: "opt_in",
  suscribir: "opt_in",
  suscribirme: "opt_in",
}

/**
 * Lowercase, without accents, punctuation or emoji, and with single spaces:
 * "  Baja!! " → "baja", "No más mensajes 🛑" → "no mas mensajes".
 */
export function normalizeReply(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** The keyword a reply is, or null when it's anything else. */
export function optKeyword(text: string): OptKeyword | null {
  return KEYWORDS[normalizeReply(text)] ?? null
}
