import { createHmac, timingSafeEqual } from "node:crypto"
import type { ConfirmationAnswer } from "@/lib/reservation-confirmation"

// What a reminder's Confirmar and Cancelar buttons send back:
// "confirm:<reservation id>:<mac>", at most 64 bytes (Telegram's limit). The
// MAC also covers the booking's date, time and customer, so a button from
// before it was moved, or passed to someone else, no longer answers for it.
// Pure (server-only for node:crypto); unit-tested.

const PREFIXES: Record<ConfirmationAnswer, string> = {
  confirm: "confirm",
  decline: "cancel",
}
const MAC_BYTES = 9
const PAYLOAD = /^(confirm|cancel):([A-Za-z0-9-]{1,40}):([A-Za-z0-9_-]{12})$/

export interface AskedBooking {
  id: string
  date: string
  startTime: string
  customerId: string | null
}

function mac(
  answer: ConfirmationAnswer,
  booking: AskedBooking,
  secret: string
): Buffer {
  return createHmac("sha256", secret)
    .update(
      [
        "reservation-confirmation",
        answer,
        booking.id,
        booking.date,
        booking.startTime,
        booking.customerId ?? "",
      ].join("|")
    )
    .digest()
    .subarray(0, MAC_BYTES)
}

export function confirmationPayload(
  answer: ConfirmationAnswer,
  booking: AskedBooking,
  secret: string
): string {
  return `${PREFIXES[answer]}:${booking.id}:${mac(answer, booking, secret).toString("base64url")}`
}

export interface ParsedPayload {
  answer: ConfirmationAnswer
  reservationId: string
  mac: string
}

/** Reads a button's payload, unchecked; null when it isn't one of these. */
export function parseConfirmationPayload(
  payload: string | null | undefined
): ParsedPayload | null {
  const match = PAYLOAD.exec(payload ?? "")
  if (!match) return null
  return {
    answer: match[1] === "confirm" ? "confirm" : "decline",
    reservationId: match[2],
    mac: match[3],
  }
}

/** Whether the payload was made for this booking as it is now. */
export function payloadMatches(
  parsed: ParsedPayload,
  booking: AskedBooking,
  secret: string
): boolean {
  const given = Buffer.from(parsed.mac, "base64url")
  return (
    given.length === MAC_BYTES &&
    timingSafeEqual(given, mac(parsed.answer, booking, secret))
  )
}
