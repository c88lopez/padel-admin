import { bookingDateText } from "@/lib/reservation-confirmation"
import { durationLabel } from "@/lib/duration-label"

// The rules and texts of the bookings the customer assistant makes by itself
// (step 6b of the workspace's communications.plan.md). Pure; the writes are
// in src/lib/ai/assistant-booking.server.ts.

/** Upcoming bookings a customer can have made by the assistant; past it, staff. */
export const BOT_MAX_BOOKINGS = 2

/** How the assistant shows as who booked. */
export const ASSISTANT_NAME = "Asistente"

// An older offer has to be made again: "sí" days later may be about
// something else.
const OFFER_VALID_MS = 24 * 60 * 60_000

/** What's booked: everything but the space, which the server picks. */
export interface BookingRequest {
  clubId: string
  activityId: string
  date: string // "YYYY-MM-DD"
  startTime: string // "HH:MM"
  durationMinutes: number
}

/** A booking offered to a conversation's customer, kept on it (JSON). */
export interface BookingOffer extends BookingRequest {
  customerId: string
  // When the customer was sent it, ISO.
  offeredAt: string
}

/**
 * Whether a message can accept an offer: it's the customer's own, sent to
 * them before they wrote the message, and recent.
 */
export function offerStands(
  offer: BookingOffer | null,
  customerId: string,
  receivedAt: Date
): offer is BookingOffer {
  if (offer?.customerId !== customerId) return false
  const age = receivedAt.getTime() - Date.parse(offer.offeredAt)
  return age > 0 && age <= OFFER_VALID_MS
}

export function sameBooking(a: BookingRequest, b: BookingRequest): boolean {
  return (
    a.clubId === b.clubId &&
    a.activityId === b.activityId &&
    a.date === b.date &&
    a.startTime === b.startTime &&
    a.durationMinutes === b.durationMinutes
  )
}

/** A booking in words, with the names the customer knows. */
export interface BookingText {
  date: string
  startTime: string
  durationMinutes: number
  club: string
  activity: string
}

const bookingText = (b: BookingText) =>
  `${b.activity} en ${b.club}, el ${bookingDateText(b.date)} a las ${b.startTime} (${durationLabel(b.durationMinutes)})`

// Written by the server, not the model, so what the customer accepts and
// what's booked are always the same.

export function offerText(booking: BookingText): string {
  return `Hay lugar: ${bookingText(booking)}. ¿Te lo reservo? Contestame "sí" y queda hecho.`
}

export function bookedText(booking: BookingText & { space: string }): string {
  return `¡Listo! Te reservé ${bookingText(booking)}, ${booking.space}. Si no podés ir, avisanos por acá.`
}

/** For staff, on a booking whose customer couldn't be told. */
export function untoldBookingText(booking: BookingText): string {
  return `Reserva hecha sin avisarle al cliente: ${bookingText(booking)}`
}
