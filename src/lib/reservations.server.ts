import { and, asc, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { reservation, reservationSeries, space, user } from "@/db/schema"
import type { Reservation } from "@/db/schema"
import { findCustomerIdByName } from "@/lib/customers.server"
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
  return rows.map(({ series, ...row }) => ({
    ...row,
    series: series && { id: series.id, rule: seriesRule(series) },
  }))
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
  await assertSpaceFree(clubId, values, { reservationId: id })
  const [updated] = await db
    .update(reservation)
    .set({
      ...values,
      customerId: await findCustomerIdByName(values.customerName),
    })
    .where(and(eq(reservation.id, id), eq(reservation.clubId, clubId)))
    .returning()
  return updated
}
