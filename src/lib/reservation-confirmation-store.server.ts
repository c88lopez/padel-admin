import { and, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import { reservation } from "@/db/schema"
import { answerStatus } from "@/lib/reservation-confirmation"
import type { ConfirmationAnswer } from "@/lib/reservation-confirmation"

// The confirmation columns' writes, in the club's scope (no auth). Asking is
// reservation-reminders.server.ts, and customers' answers arrive through
// reservation-replies.server.ts and the assistant's tools.

export const NO_CONFIRMATION = {
  confirmationStatus: null,
  confirmationRequestedAt: null,
  confirmationResponse: null,
  confirmationRespondedAt: null,
  confirmationMessageId: null,
}

/**
 * Forgets the confirmation of the bookings an edit is about to move to
 * another date, time or customer, so they're asked again. Runs before the
 * edit: it compares with what's saved.
 */
export async function clearOutdatedConfirmations(
  tx: Tx,
  ids: string[],
  next: { date?: string; startTime: string; customerId: string | null }
): Promise<void> {
  if (ids.length === 0) return
  await tx
    .update(reservation)
    .set(NO_CONFIRMATION)
    .where(
      and(
        inArray(reservation.id, ids),
        or(
          next.date === undefined ? undefined : ne(reservation.date, next.date),
          ne(reservation.startTime, next.startTime),
          sql`${reservation.customerId} IS DISTINCT FROM ${next.customerId}`
        )
      )
    )
}

/**
 * Saves a customer's answer: a later one replaces it, an older one (events
 * can arrive out of order) or the same one again doesn't.
 */
export async function recordConfirmationAnswer(
  clubId: string,
  reservationId: string,
  answer: {
    answer: ConfirmationAnswer
    // The button's label, or what the customer typed.
    response: string
    messageId: string
    at: Date
  }
): Promise<void> {
  await db
    .update(reservation)
    .set({
      confirmationStatus: answerStatus(answer.answer),
      confirmationResponse: answer.response,
      confirmationRespondedAt: answer.at,
      confirmationMessageId: answer.messageId,
    })
    .where(
      and(
        eq(reservation.id, reservationId),
        eq(reservation.clubId, clubId),
        or(
          isNull(reservation.confirmationRespondedAt),
          lte(reservation.confirmationRespondedAt, answer.at)
        )
      )
    )
}
