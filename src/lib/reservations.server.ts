import { asc, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { reservation, space, user } from "@/db/schema"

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
}

/**
 * The club's reservations. "Booked by" is the user's current name, or the
 * name saved at booking time once the user is gone.
 */
export function listReservationRecords(
  clubId: string
): Promise<ReservationListItem[]> {
  return db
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
    })
    .from(reservation)
    .innerJoin(space, eq(reservation.spaceId, space.id))
    .leftJoin(user, eq(reservation.bookedByUserId, user.id))
    .where(eq(reservation.clubId, clubId))
    .orderBy(
      asc(reservation.date),
      asc(space.sortOrder),
      asc(reservation.startTime)
    )
}
