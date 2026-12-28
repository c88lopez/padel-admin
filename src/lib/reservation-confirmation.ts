/**
 * A booking's confirmation: the customer is asked before it and answers
 * Confirmar or Cancelar. Pure, so client and server share it. A decline never
 * deletes the booking: staff decide. See "Reservation confirmation" in the
 * workspace's communications.plan.md.
 */
import { classStatus } from "@/lib/classes"
import { format, parseISO } from "date-fns"
import { es } from "date-fns/locale"
import { SKIP_LABELS } from "@/lib/campaign-recipients"
import type { SkipReason } from "@/lib/campaign-recipients"

export const CONFIRMATION_STATUSES = [
  "pending",
  "confirmed",
  "declined",
] as const
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number]

/** null = nobody asked yet. */
export function confirmationLabel(status: ConfirmationStatus | null): string {
  switch (status) {
    case null:
      return "Sin pedir"
    case "pending":
      return "Pendiente"
    case "confirmed":
      return "Confirmada"
    case "declined":
      return "Rechazada"
  }
}

// The reservations list's filter: every booking, the ones nobody was asked
// about, or one status.
export const CONFIRMATION_FILTERS = [
  "all",
  "notAsked",
  ...CONFIRMATION_STATUSES,
] as const
export type ConfirmationFilter = (typeof CONFIRMATION_FILTERS)[number]

export function matchesConfirmation(
  status: ConfirmationStatus | null,
  filter: ConfirmationFilter
): boolean {
  if (filter === "all") return true
  return filter === "notAsked" ? status === null : status === filter
}

export type ConfirmationAnswer = "confirm" | "decline"

export function answerStatus(answer: ConfirmationAnswer): ConfirmationStatus {
  return answer === "confirm" ? "confirmed" : "declined"
}

/** "martes 16 de diciembre", as the customer reads a booking's date. */
export function bookingDateText(date: string): string {
  return format(parseISO(date), "EEEE d 'de' MMMM", { locale: es })
}

/** What the customer gets back after confirming. */
export function confirmedReply(booking: {
  date: string
  startTime: string
  club: string
}): string {
  return `¡Listo! Te esperamos el ${bookingDateText(booking.date)} a las ${booking.startTime} en ${booking.club}.`
}

// A button of a booking that was moved, deleted or already started.
export const STALE_REPLY =
  "Esa reserva cambió o ya pasó, así que no pudimos tomar tu respuesta. Le avisamos al club, que te va a responder por acá."

/** Whether staff can ask about it: a customer to write to, and not started. */
export function canAskToConfirm(
  booking: {
    hasCustomer: boolean
    date: string
    startTime: string
    durationMinutes: number
  },
  now?: Date
): boolean {
  return (
    booking.hasCustomer &&
    classStatus(
      booking.date,
      booking.startTime,
      booking.durationMinutes,
      now
    ) === "Upcoming"
  )
}

// Why a booking can't be asked about.
export type ReminderRefusal = SkipReason | "missingValues"

export function refusalLabel(reason: ReminderRefusal): string {
  return reason === "missingValues"
    ? "La plantilla del recordatorio usa datos que el club no tiene cargados. Complétalos en Configuración → General."
    : `${SKIP_LABELS[reason]}.`
}
