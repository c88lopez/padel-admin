import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { reservation } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { broadcastValues } from "@/lib/campaign-recipients"
import * as service from "@/lib/communications-service.server"
import {
  parseConfirmationPayload,
  payloadMatches,
} from "@/lib/confirmation-payload.server"
import type { ParsedPayload } from "@/lib/confirmation-payload.server"
import { recordInboundMessage } from "@/lib/conversation-inbound.server"
import type { InboundMessage } from "@/lib/conversation-inbound.server"
import { AppError } from "@/lib/errors"
import { loadBroadcastClub } from "@/lib/message-campaigns.server"
import { renderTemplate } from "@/lib/message-templates"
import { requireSystemTemplate } from "@/lib/message-templates.server"
import { listActiveClubs } from "@/lib/organization-clubs.server"
import { organizationScope } from "@/lib/organization-scope.server"
import {
  bookingDateText,
  confirmedReply,
  STALE_REPLY,
} from "@/lib/reservation-confirmation"
import { recordConfirmationAnswer } from "@/lib/reservation-confirmation-store.server"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { zonedWallTimeToUtcMs } from "@/lib/tz"

// What a customer answers to a reminder with its buttons, on either channel
// (no auth). Typed answers go to the assistant, whose tools save the same.

/** Signs the buttons: derived from BETTER_AUTH_SECRET, like Telegram's links. */
export function confirmationSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret)
    throw new AppError(
      "errors.confirmation.unavailable",
      "Las confirmaciones no están configuradas."
    )
  return `reservation-confirmation:${secret}`
}

const columns = {
  id: reservation.id,
  clubId: reservation.clubId,
  date: reservation.date,
  startTime: reservation.startTime,
  customerId: reservation.customerId,
  customerName: reservation.customerName,
}

/**
 * The booking a button is for, in whichever club has it; null when it's gone,
 * was moved since the button was sent, or had started when it was pressed.
 */
async function answeredBooking(payload: ParsedPayload, at: Date) {
  for (const { id: clubId } of await listActiveClubs()) {
    const found = await withClubScope(clubId, async () => {
      const row = (
        await db
          .select(columns)
          .from(reservation)
          .where(
            and(
              eq(reservation.id, payload.reservationId),
              eq(reservation.clubId, clubId)
            )
          )
      ).at(0)
      if (!row) return null
      const { timezone } = await getReservationSettingsRecord(clubId)
      const started =
        zonedWallTimeToUtcMs(row.date, row.startTime, timezone) <= at.getTime()
      return { row, started }
    })
    if (!found) continue
    return !found.started &&
      payloadMatches(payload, found.row, confirmationSecret())
      ? found.row
      : null
  }
  return null
}

async function replyText(
  answer: ParsedPayload["answer"],
  booking: NonNullable<Awaited<ReturnType<typeof answeredBooking>>>
): Promise<string> {
  const club = await loadBroadcastClub(booking.clubId)
  if (answer === "confirm")
    return confirmedReply({ ...booking, club: club.name })
  // Free text, since they just wrote: this template needs no approval here.
  const template = await requireSystemTemplate("reservation_cancelled_ack")
  return renderTemplate(template.body, {
    ...broadcastValues(club, booking.customerName),
    fecha: bookingDateText(booking.date),
    hora: booking.startTime,
  })
}

/**
 * Takes a press on a reminder's Confirmar or Cancelar: saves it on the
 * booking, files it in the inbox and answers. A cancellation, or a button
 * that no longer counts, is flagged for staff. False when the message isn't
 * one. Runs again when the service redelivers the event: the writes are
 * repeatable and the answer's key is the message's.
 */
export async function handleReservationReply(
  message: InboundMessage & { kind: string; buttonPayload?: string | null },
  // Who the contact is, for a button whose booking is gone.
  customerIds: readonly string[]
): Promise<boolean> {
  const payload =
    message.kind === "button_reply"
      ? parseConfirmationPayload(message.buttonPayload)
      : null
  if (!payload) return false
  const booking = await answeredBooking(payload, message.receivedAt)
  if (booking)
    await withClubScope(booking.clubId, () =>
      recordConfirmationAnswer(booking.clubId, booking.id, {
        answer: payload.answer,
        response: message.body,
        messageId: message.id,
        at: message.receivedAt,
      })
    )
  const filed = await recordInboundMessage(
    booking ? { ...message, replyToClubId: booking.clubId } : message,
    {
      customerIds: booking?.customerId ? [booking.customerId] : customerIds,
      needsAttention: !booking || payload.answer === "decline",
    }
  )
  if (!filed) return true
  await service.sendMessage(organizationScope(), {
    senderId: message.senderId,
    to: message.contactId,
    text: booking ? await replyText(payload.answer, booking) : STALE_REPLY,
    metadata: {
      purpose: "confirmation",
      ...(booking
        ? {
            clubId: booking.clubId,
            reservationId: booking.id,
            ...(booking.customerId ? { customerId: booking.customerId } : {}),
          }
        : {}),
      ...(message.channel === "telegram"
        ? { channel: "telegram", chatId: message.contactId }
        : {}),
    },
    idempotencyKey: `confirmation-reply:${message.id}`,
  })
  return true
}
