import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  conversation,
  reservation,
  reservationSeries,
  space,
  user,
} from "@/db/schema"
import type { NewReservation, Reservation } from "@/db/schema"
import { findCustomerIdByName } from "@/lib/customers.server"
import type { ConfirmationStatus } from "@/lib/reservation-confirmation"
import { clearOutdatedConfirmations } from "@/lib/reservation-confirmation-store.server"
import { assertBookingAllowed } from "@/lib/reservation-settings.server"
import { assertSpaceBookable, assertSpaceFree } from "@/lib/spaces.server"
import type { PaymentStatus } from "@/lib/reservations"
import { seriesRule } from "@/lib/series"
import type { RecurrenceRule } from "@/lib/recurrence"

// Reservation enriched with its court's display name/number for the UI.
export interface ReservationListItem {
  id: string
  spaceId: string
  spaceName: string
  spaceType: string
  spaceNumber: number
  customerName: string
  bookedBy: string
  date: string
  startTime: string
  durationMinutes: number
  paymentStatus: string
  // The series the booking belongs to; null for a one-off booking.
  series: { id: string; rule: RecurrenceRule } | null
  // Whether it's linked to a customer: only those can be asked to confirm.
  hasCustomer: boolean
  confirmation: {
    status: ConfirmationStatus | null
    requestedAt: Date | null
    response: string | null
    respondedAt: Date | null
  }
  // The customer's latest conversation in the inbox, if they ever wrote.
  conversationId: string | null
}

/**
 * The club's reservations. "Booked by" is the user's current name, or the
 * name saved at booking time once the user is gone.
 */
export async function listReservationRecords(
  clubId: string
): Promise<ReservationListItem[]> {
  const rows = await db
    .select({
      id: reservation.id,
      spaceId: reservation.spaceId,
      spaceName: space.name,
      spaceType: space.type,
      spaceNumber: space.sortOrder,
      customerName: reservation.customerName,
      bookedBy: sql<string>`coalesce(${user.name}, ${reservation.bookedBy})`,
      date: reservation.date,
      startTime: reservation.startTime,
      durationMinutes: reservation.durationMinutes,
      paymentStatus: reservation.paymentStatus,
      series: reservationSeries,
      customerId: reservation.customerId,
      confirmation: {
        status: reservation.confirmationStatus,
        requestedAt: reservation.confirmationRequestedAt,
        response: reservation.confirmationResponse,
        respondedAt: reservation.confirmationRespondedAt,
      },
    })
    .from(reservation)
    .innerJoin(space, eq(reservation.spaceId, space.id))
    .leftJoin(user, eq(reservation.bookedByUserId, user.id))
    .leftJoin(reservationSeries, eq(reservation.seriesId, reservationSeries.id))
    .where(eq(reservation.clubId, clubId))
    .orderBy(
      asc(reservation.date),
      asc(space.sortOrder),
      asc(reservation.startTime)
    )
  const conversations = await latestConversations([
    ...new Set(rows.flatMap((r) => r.customerId ?? [])),
  ])
  return rows.map(({ series, customerId, ...row }) => ({
    ...row,
    hasCustomer: customerId !== null,
    conversationId: (customerId && conversations.get(customerId)) || null,
    series: series && { id: series.id, rule: seriesRule(series) },
  }))
}

// Each of the customers' conversation with the latest message.
async function latestConversations(
  customerIds: string[]
): Promise<Map<string, string>> {
  if (customerIds.length === 0) return new Map()
  const rows = await db
    .selectDistinctOn([conversation.customerId], {
      customerId: conversation.customerId,
      id: conversation.id,
    })
    .from(conversation)
    .where(
      and(
        inArray(conversation.customerId, customerIds),
        isNotNull(conversation.lastMessageAt)
      )
    )
    .orderBy(conversation.customerId, desc(conversation.lastMessageAt))
  return new Map(
    rows.flatMap((r) => (r.customerId ? [[r.customerId, r.id] as const] : []))
  )
}

export type NewBooking = Pick<
  NewReservation,
  | "spaceId"
  | "customerName"
  | "customerId"
  | "bookedBy"
  | "bookedByUserId"
  | "date"
  | "startTime"
  | "durationMinutes"
  | "paymentStatus"
  | "sourceMessageId"
>

/** Books a space once, under the club's rules, whoever books it. */
export async function createReservationRecord(
  clubId: string,
  data: NewBooking
): Promise<Reservation> {
  await assertSpaceBookable(clubId, data.spaceId, "bookings")
  await assertBookingAllowed(clubId, data)
  return db.transaction(async (tx) => {
    await assertSpaceFree(tx, clubId, data)
    const [created] = await tx
      .insert(reservation)
      .values({ ...data, clubId })
      .returning()
    return created
  })
}

export interface ReservationUpdate {
  id: string
  spaceId: string
  customerName: string
  date: string
  startTime: string
  durationMinutes: number
  // Left as it is when not given (series edits never change it).
  paymentStatus?: PaymentStatus
}

/** Edits one booking (a series' booking alone keeps its series date). */
export async function updateReservationRecord(
  clubId: string,
  data: ReservationUpdate
): Promise<Reservation | undefined> {
  const { id, ...values } = data
  await assertSpaceBookable(clubId, values.spaceId, "bookings")
  await assertBookingAllowed(clubId, values)
  const customerId = await findCustomerIdByName(values.customerName)
  return db.transaction(async (tx) => {
    await assertSpaceFree(tx, clubId, values, { reservationId: id })
    await clearOutdatedConfirmations(tx, [id], { ...values, customerId })
    const updated = await tx
      .update(reservation)
      .set({ ...values, customerId })
      .where(and(eq(reservation.id, id), eq(reservation.clubId, clubId)))
      .returning()
    return updated.at(0)
  })
}
