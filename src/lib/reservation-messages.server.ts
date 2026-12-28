import { eq, sql } from "drizzle-orm"
import { db } from "@/db"
import { activity, reservation, space, user } from "@/db/schema"
import { spaceDisplayName } from "@/lib/activities/spaces"
import { activityDisplayName } from "@/lib/activities/templates"
import { broadcastValues } from "@/lib/campaign-recipients"
import type { BroadcastClub } from "@/lib/campaign-recipients"
import { durationLabel } from "@/lib/duration-label"
import type { TemplateVariable } from "@/lib/message-templates"
import { bookingDateText } from "@/lib/reservation-confirmation"

// What the messages about a booking are filled in with: the reminder and the
// answer to a cancellation can use the same variables. No auth.

const bookingColumns = {
  id: reservation.id,
  date: reservation.date,
  startTime: reservation.startTime,
  durationMinutes: reservation.durationMinutes,
  clubId: reservation.clubId,
  customerId: reservation.customerId,
  customerName: reservation.customerName,
  bookedBy: sql<string>`coalesce(${user.name}, ${reservation.bookedBy})`,
  spaceName: space.name,
  spaceType: space.type,
  activity,
}

/** Bookings with all a message can say about them (in a club scope). */
export const selectBookings = () =>
  db
    .select(bookingColumns)
    .from(reservation)
    .innerJoin(space, eq(space.id, reservation.spaceId))
    .leftJoin(activity, eq(activity.id, space.activityId))
    .leftJoin(user, eq(user.id, reservation.bookedByUserId))

export type MessageBooking = Awaited<ReturnType<typeof selectBookings>>[number]

/** Every template variable's value for a booking. */
export function bookingValues(
  booking: MessageBooking,
  club: BroadcastClub
): Partial<Record<TemplateVariable, string>> {
  return {
    ...broadcastValues(club, booking.customerName),
    fecha: bookingDateText(booking.date),
    hora: booking.startTime,
    duracion: durationLabel(booking.durationMinutes),
    espacio: spaceDisplayName({
      name: booking.spaceName,
      type: booking.spaceType,
    }),
    actividad: booking.activity ? activityDisplayName(booking.activity) : "",
    reservado_por: booking.bookedBy.trim(),
  }
}
