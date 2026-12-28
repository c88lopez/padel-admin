import { createServerFn } from "@tanstack/react-start"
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
import {
  listReservationRecords,
  updateReservationRecord,
} from "@/lib/reservations.server"
import {
  createReservationSeriesRecord,
  deleteReservationRecord,
  fillReservationSeriesAhead,
  updateReservationSeriesRecord,
} from "@/lib/reservation-series.server"
import { isoDate, recurrenceRuleInput } from "@/lib/recurrence-input"
import type { ReservationListItem } from "@/lib/reservations.server"
import { assertBookingAllowed } from "@/lib/reservation-settings.server"
import { AppError } from "@/lib/errors"
import { requestConfirmation } from "@/lib/reservation-reminders.server"

const reservationInput = z.object({
  spaceId: z.string().min(1),
  customerName: z.string().min(1),
  date: isoDate,
  startTime: z.string().regex(TIME_OF_DAY_RE),
  durationMinutes: z.coerce.number().int().min(15).max(360),
  paymentStatus: z.enum(PAYMENT_STATUSES),
})

const reservationSeriesInput = reservationInput
  .omit({ date: true, paymentStatus: true })
  .extend({ rule: recurrenceRuleInput })

export type { ReservationListItem } from "@/lib/reservations.server"
export type { ReservationSeriesEditResult } from "@/lib/reservation-series.server"

export const listReservations = createServerFn({ method: "GET" }).handler(
  async (): Promise<ReservationListItem[]> => {
    const clubId = await currentClubId()
    await fillReservationSeriesAhead(clubId)
    return listReservationRecords(clubId)
  }
)

// Who's booking, and in which club: bookings keep their author.
async function bookingAuthor() {
  const session = await requirePermission("reservations:manage")
  const clubId = await resolveActiveClubId(session.user)
  if (!clubId)
    throw new AppError(
      "errors.clubContextRequired",
      "Esta acción requiere un club activo."
    )
  return { clubId, user: session.user }
}

export const createReservation = createServerFn({ method: "POST" })
  .validator((data: unknown) => reservationInput.parse(data))
  .handler(async ({ data }) => {
    const { clubId, user } = await bookingAuthor()
    await assertSpaceBookable(clubId, data.spaceId, "bookings")
    await assertBookingAllowed(clubId, data)
    await assertSpaceFree(clubId, data)
    const [created] = await db
      .insert(reservation)
      .values({
        ...data,
        customerId: await findCustomerIdByName(data.customerName),
        bookedBy: user.name,
        bookedByUserId: user.id,
        clubId,
      })
      .returning()
    return created
  })

export const createReservationSeries = createServerFn({ method: "POST" })
  .validator((data: unknown) => reservationSeriesInput.parse(data))
  .handler(async ({ data }) => {
    const { clubId, user } = await bookingAuthor()
    return createReservationSeriesRecord(clubId, data, {
      name: user.name,
      userId: user.id,
    })
  })

export const updateReservation = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    reservationInput.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) =>
    updateReservationRecord(await requireClubId("reservations:manage"), data)
  )

export const updateReservationSeries = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    reservationInput
      .extend({
        paymentStatus: reservationInput.shape.paymentStatus.optional(),
        id: z.string().min(1),
        scope: z.enum(["following", "all"]),
        rule: recurrenceRuleInput,
        confirmed: z.boolean(),
      })
      .parse(data)
  )
  .handler(async ({ data }) =>
    updateReservationSeriesRecord(
      await requireClubId("reservations:manage"),
      data
    )
  )

export const deleteReservation = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        scope: z.enum(["this", "following", "all"]).default("this"),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    await deleteReservationRecord(
      await requireClubId("reservations:manage"),
      data.id,
      data.scope
    )
    return { id: data.id }
  })

/** Pedir confirmación: writes to the booking's customer now, or again. */
export const requestReservationConfirmation = createServerFn({
  method: "POST",
})
  .validator((data: unknown) =>
    // The key is made once per click, so a retry sends nothing twice.
    z.object({ id: z.string().min(1), key: z.uuid() }).parse(data)
  )
  .handler(async ({ data }) => {
    await requestConfirmation(
      await requireClubId("reservations:manage"),
      data.id,
      data.key
    )
  })
