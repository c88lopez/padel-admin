import { createServerFn } from "@tanstack/react-start"
import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { PAYMENT_STATUSES } from "@/lib/reservations"
import { TIME_OF_DAY_RE } from "@/lib/time-of-day"
import { db } from "@/db"
import { reservation } from "@/db/schema"
import {
  currentClubId,
  requireClubId,
  requirePermission,
  resolveActiveClubId,
} from "@/lib/auth.server"
import { assertSpaceBookable, assertSpaceFree } from "@/lib/spaces.server"
import { findCustomerIdByName } from "@/lib/customers.server"
import { listReservationRecords } from "@/lib/reservations.server"
import type { ReservationListItem } from "@/lib/reservations.server"
import {
  assertBookingAllowed,
  assertCancellationAllowed,
} from "@/lib/reservation-settings.server"
import { AppError } from "@/lib/errors"

const reservationInput = z.object({
  spaceId: z.string().min(1),
  customerName: z.string().min(1),
  date: z.string().min(1), // "YYYY-MM-DD"
  startTime: z.string().regex(TIME_OF_DAY_RE),
  durationMinutes: z.coerce.number().int().min(15).max(360),
  paymentStatus: z.enum(PAYMENT_STATUSES),
})

export type { ReservationListItem } from "@/lib/reservations.server"

export const listReservations = createServerFn({ method: "GET" }).handler(
  async (): Promise<ReservationListItem[]> =>
    listReservationRecords(await currentClubId())
)

export const createReservation = createServerFn({ method: "POST" })
  .validator((data: unknown) => reservationInput.parse(data))
  .handler(async ({ data }) => {
    const session = await requirePermission("reservations:manage")
    const clubId = await resolveActiveClubId(session.user)
    if (!clubId)
      throw new AppError(
        "errors.clubContextRequired",
        "Esta acción requiere un club activo."
      )
    await assertSpaceBookable(clubId, data.spaceId, "bookings")
    await assertBookingAllowed(clubId, data)
    await assertSpaceFree(clubId, data)
    const [created] = await db
      .insert(reservation)
      .values({
        ...data,
        customerId: await findCustomerIdByName(clubId, data.customerName),
        bookedBy: session.user.name,
        bookedByUserId: session.user.id,
        clubId,
      })
      .returning()
    return created
  })

export const updateReservation = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    reservationInput.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    const clubId = await requireClubId("reservations:manage")
    const { id, ...values } = data
    await assertSpaceBookable(clubId, values.spaceId, "bookings")
    await assertBookingAllowed(clubId, values, { excludeId: id })
    await assertSpaceFree(clubId, values, { reservationId: id })
    const [updated] = await db
      .update(reservation)
      .set({
        ...values,
        customerId: await findCustomerIdByName(clubId, values.customerName),
      })
      .where(and(eq(reservation.id, id), eq(reservation.clubId, clubId)))
      .returning()
    return updated
  })

export const deleteReservation = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const clubId = await requireClubId("reservations:manage")
    const existing = await db
      .select({
        date: reservation.date,
        startTime: reservation.startTime,
      })
      .from(reservation)
      .where(and(eq(reservation.id, data.id), eq(reservation.clubId, clubId)))
      .limit(1)
    if (existing.length > 0)
      await assertCancellationAllowed(clubId, existing[0])
    await db
      .delete(reservation)
      .where(and(eq(reservation.id, data.id), eq(reservation.clubId, clubId)))
    return { id: data.id }
  })
