import { and, asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { reservation, reservationSeries } from "@/db/schema"
import type { Reservation, ReservationSeries } from "@/db/schema"
import type { PaymentStatus } from "@/lib/reservations"
import { AppError } from "@/lib/errors"
import { assertSpaceBookable, findSpaceConflicts } from "@/lib/spaces.server"
import { findCustomerIdByName } from "@/lib/customers.server"
import { clubNow } from "@/lib/classes.server"
import type { ClubNow } from "@/lib/classes.server"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import {
  bookingRuleError,
  datesOutsideHours,
  validateAdvanceWindow,
  validateCancellation,
} from "@/lib/reservation-settings"
import type { ReservationSettingsData } from "@/lib/reservation-settings"
import {
  clearOutdatedConfirmations,
  NO_CONFIRMATION,
} from "@/lib/reservation-confirmation-store.server"
import { updateReservationRecord } from "@/lib/reservations.server"
import { addDays, occurrences, sameRecurrence } from "@/lib/recurrence"
import type { RecurrenceRule } from "@/lib/recurrence"
import { calendarDaysBetween, nowInZone, todayInZone } from "@/lib/tz"
import {
  assertSeriesSize,
  planReconcile,
  planScopedDelete,
  ruleColumns,
  scopedOccurrences,
  seriesClosedError,
  seriesConflictsError,
  seriesHorizon,
  seriesRule,
} from "@/lib/series"
import type { SeriesScope } from "@/lib/series"
import {
  deleteOccurrence,
  deleteScoped,
  endSeriesRow,
  fillAhead,
  lockSeriesRow,
  moveKeptOccurrences,
} from "@/lib/series-store.server"

// Data access for recurring bookings (a "turno fijo"): creating a series,
// filling it ahead, and editing or deleting it with a scope, as classes do.
// Each date is a normal reservation; payment stays per date, so series edits
// never touch it and new dates start unpaid.

export interface ReservationSeriesInput {
  spaceId: string
  customerName: string
  startTime: string
  durationMinutes: number
  rule: RecurrenceRule
}

export function reservationNotFound(): AppError {
  return new AppError(
    "errors.reservation.notFound",
    "Esa reserva ya no existe."
  )
}

// Opening hours hold on every date; `seriesDateOf` names a moved date by its
// series date, as the drawer knows it.
function assertSeriesOpen(
  settings: ReservationSettingsData,
  dates: string[],
  slot: { startTime: string; durationMinutes: number },
  seriesDateOf: (date: string) => string = (date) => date
): void {
  const closed = datesOutsideHours(settings, dates, slot)
  if (closed.length > 0) {
    throw seriesClosedError("reservation", closed.map(seriesDateOf))
  }
}

/**
 * Creates a recurring booking: the series and its bookings up to 12 months
 * ahead, in one transaction, all unpaid. Opening hours hold on every date,
 * the advance window only on the first (a fixed booking reaches past it by
 * design). Refuses it when the club is closed or the space is taken on any of
 * its dates, naming them (`all` lists every one, to resend as exdates).
 */
export async function createReservationSeriesRecord(
  clubId: string,
  data: ReservationSeriesInput,
  bookedBy: { name: string; userId: string | null },
  now: Date = new Date()
): Promise<ReservationSeries> {
  const { rule, ...fields } = data
  await assertSpaceBookable(clubId, fields.spaceId, "bookings")
  const settings = await getReservationSettingsRecord(clubId)
  const generatedUntil = seriesHorizon(todayInZone(settings.timezone, now))
  const dates = occurrences(rule, rule.startDate, generatedUntil)
  assertSeriesSize("reservation", dates)
  assertSeriesOpen(settings, dates, fields)
  const tooEarlyOrLate = validateAdvanceWindow(
    settings,
    { date: dates[0], startTime: fields.startTime },
    now
  )
  if (tooEarlyOrLate) throw bookingRuleError(tooEarlyOrLate)
  const shared = {
    ...fields,
    customerId: await findCustomerIdByName(fields.customerName),
    bookedBy: bookedBy.name,
    bookedByUserId: bookedBy.userId,
    clubId,
  }
  return db.transaction(async (tx) => {
    const conflicts = await findSpaceConflicts(
      tx,
      clubId,
      fields.spaceId,
      dates,
      fields
    )
    if (conflicts.length > 0)
      throw seriesConflictsError("reservation", conflicts)
    const [created] = await tx
      .insert(reservationSeries)
      .values({ ...shared, ...ruleColumns(rule), generatedUntil })
      .returning()
    await tx.insert(reservation).values(
      dates.map((date) => ({
        ...shared,
        date,
        paymentStatus: "unpaid" as const,
        seriesId: created.id,
        seriesDate: date,
      }))
    )
    return created
  })
}

/**
 * Tops up the club's booking series up to 12 months ahead, so series that
 * never end keep going. Runs lazily when reservations are listed. A date
 * whose space is now taken, or on which the club is now closed at that time,
 * is skipped and kept in the series' exdates.
 */
export async function fillReservationSeriesAhead(
  clubId: string,
  now: Date = new Date()
): Promise<void> {
  const settings = await getReservationSettingsRecord(clubId)
  await fillAhead({
    kind: "reservation",
    clubId,
    horizon: seriesHorizon(todayInZone(settings.timezone, now)),
    skipped: async (tx, series, dates) => {
      const closed = datesOutsideHours(settings, dates, series)
      const taken = await findSpaceConflicts(
        tx,
        clubId,
        series.spaceId,
        dates,
        series
      )
      return dates.filter((d) => closed.includes(d) || taken.includes(d))
    },
    insert: async (tx, series, dates) => {
      await tx
        .insert(reservation)
        .values(
          dates.map((date) => ({
            spaceId: series.spaceId,
            customerName: series.customerName,
            customerId: series.customerId,
            bookedBy: series.bookedBy,
            bookedByUserId: series.bookedByUserId,
            startTime: series.startTime,
            durationMinutes: series.durationMinutes,
            paymentStatus: "unpaid" as const,
            date,
            clubId,
            seriesId: series.id,
            seriesDate: date,
          }))
        )
        .onConflictDoNothing()
    },
  })
}

type SeriesReservation = Reservation & { seriesDate: string }

async function seriesReservations(
  seriesId: string
): Promise<SeriesReservation[]> {
  const rows = await db
    .select()
    .from(reservation)
    .where(eq(reservation.seriesId, seriesId))
    .orderBy(asc(reservation.seriesDate))
  return rows.flatMap((r) =>
    r.seriesDate ? [{ ...r, seriesDate: r.seriesDate }] : []
  )
}

// The booking and its series (null for a one-off booking), in this club.
async function reservationWithSeries(clubId: string, id: string) {
  const rows = await db
    .select({ res: reservation, series: reservationSeries })
    .from(reservation)
    .leftJoin(reservationSeries, eq(reservationSeries.id, reservation.seriesId))
    .where(and(eq(reservation.id, id), eq(reservation.clubId, clubId)))
  return rows.at(0)
}

/**
 * Deletes a booking, or with a scope its series' later bookings too (as
 * classes do): "this" keeps its date as an exdate, "following" ends the
 * series the day before, "all" removes every booking that hasn't ended. The
 * cancellation cutoff holds for every booking removed.
 */
export async function deleteReservationRecord(
  clubId: string,
  id: string,
  scope: SeriesScope = "this",
  now: Date = new Date()
): Promise<void> {
  const found = await reservationWithSeries(clubId, id)
  if (!found) return
  const { res, series } = found
  const settings = await getReservationSettingsRecord(clubId)
  const assertCancellable = (
    bookings: { date: string; startTime: string }[]
  ) => {
    for (const booking of bookings) {
      const error = validateCancellation(settings, booking, now)
      if (error) throw bookingRuleError(error)
    }
  }
  if (!series || !res.seriesDate) {
    assertCancellable([res])
    await db.delete(reservation).where(eq(reservation.id, res.id))
    return
  }
  const occurrence = { ...res, seriesId: series.id, seriesDate: res.seriesDate }
  if (scope === "this") {
    assertCancellable([res])
    await deleteOccurrence("reservation", occurrence, reservationNotFound)
    return
  }
  const plan = planScopedDelete(
    await seriesReservations(series.id),
    occurrence,
    scope,
    nowInZone(settings.timezone, now)
  )
  assertCancellable(plan.remove)
  await deleteScoped("reservation", series.id, plan, reservationNotFound)
}

export interface ReservationSeriesEdit {
  id: string
  scope: "following" | "all"
  spaceId: string
  customerName: string
  // The edited booking's date; moving it moves the series by as many days.
  date: string
  startTime: string
  durationMinutes: number
  // The rule from the drawer. Its start is worked out here, from the scope.
  rule: RecurrenceRule
  // Bookings the new rule drops are only removed once the admin confirmed.
  confirmed: boolean
  // The edited booking's own payment: payment is per date, so it changes on
  // that booking only.
  paymentStatus?: PaymentStatus
}

export type ReservationSeriesEditResult =
  | { saved: true }
  | { saved: false; removedReservations: number; removedPaid: number }

/**
 * Edits "this and following" or "all" bookings of a series, as classes do.
 * With the same rule and days, the fields change in place on every booking in
 * scope. Otherwise the series is split where the scope starts (unless that's
 * its first booking) and the bookings in scope are reconciled with the new
 * rule. Bookings it drops are only removed once `confirmed`; until then their
 * count (and how many were paid) is returned. Payment is never changed, and
 * the advance window isn't checked: the bookings already exist.
 */
export async function updateReservationSeriesRecord(
  clubId: string,
  data: ReservationSeriesEdit,
  now?: ClubNow
): Promise<ReservationSeriesEditResult> {
  const result = await editSeries(clubId, data, now)
  if (result.saved && data.paymentStatus) {
    await db
      .update(reservation)
      .set({ paymentStatus: data.paymentStatus })
      .where(and(eq(reservation.id, data.id), eq(reservation.clubId, clubId)))
  }
  return result
}

async function editSeries(
  clubId: string,
  data: ReservationSeriesEdit,
  now?: ClubNow
): Promise<ReservationSeriesEditResult> {
  const found = await reservationWithSeries(clubId, data.id)
  if (!found) throw reservationNotFound()
  const { res, series } = found
  const fields = {
    spaceId: data.spaceId,
    customerName: data.customerName,
    startTime: data.startTime,
    durationMinutes: data.durationMinutes,
  }
  if (!series || !res.seriesDate) {
    await updateReservationRecord(clubId, {
      ...fields,
      id: res.id,
      date: data.date,
    })
    return { saved: true }
  }
  await assertSpaceBookable(clubId, fields.spaceId, "bookings")
  const settings = await getReservationSettingsRecord(clubId)
  const clock = now ?? (await clubNow(clubId))
  const bookings = await seriesReservations(series.id)
  const scoped = scopedOccurrences(
    bookings,
    { ...res, seriesDate: res.seriesDate },
    data.scope,
    clock
  )
  const from = scoped.at(0)?.seriesDate
  if (!from) return { saved: true }
  const shift = calendarDaysBetween(res.seriesDate, data.date)
  const start = addDays(from, shift)
  const rule: RecurrenceRule = {
    ...data.rule,
    startDate: start,
    exdates: [
      ...new Set([
        ...series.exdates.filter((d) => d >= start),
        ...data.rule.exdates,
      ]),
    ],
  }
  const newExdates = data.rule.exdates.some((d) => !series.exdates.includes(d))
  const values = {
    ...fields,
    customerId: await findCustomerIdByName(fields.customerName),
  }

  if (shift === 0 && !newExdates && sameRecurrence(rule, seriesRule(series))) {
    const byDate = new Map(scoped.map((r) => [r.date, r.seriesDate]))
    const seriesDateOf = (d: string) => byDate.get(d) ?? d
    const dates = scoped.map((r) => r.date)
    assertSeriesOpen(settings, dates, fields, seriesDateOf)
    await db.transaction(async (tx) => {
      await lockSeriesRow(tx, "reservation", series.id, reservationNotFound)
      const conflicts = await findSpaceConflicts(
        tx,
        clubId,
        fields.spaceId,
        dates,
        fields,
        { seriesId: series.id }
      )
      if (conflicts.length > 0)
        throw seriesConflictsError("reservation", conflicts.map(seriesDateOf))
      await clearOutdatedConfirmations(
        tx,
        scoped.map((r) => r.id),
        values
      )
      await tx
        .update(reservation)
        .set(values)
        .where(
          inArray(
            reservation.id,
            scoped.map((r) => r.id)
          )
        )
      await tx
        .update(reservationSeries)
        .set(values)
        .where(eq(reservationSeries.id, series.id))
    })
    return { saved: true }
  }

  const horizon = seriesHorizon(clock.date)
  const newDates = occurrences(rule, start, horizon)
  assertSeriesSize("reservation", newDates)
  const plan = planReconcile(scoped, newDates, shift)
  if (plan.remove.length > 0 && !data.confirmed) {
    return {
      saved: false,
      removedReservations: plan.remove.length,
      removedPaid: plan.remove.filter((r) => r.paymentStatus !== "unpaid")
        .length,
    }
  }
  const seriesDateOf = new Map([
    ...plan.keep.map((k) => [k.date, k.seriesDate] as const),
    ...plan.add.map((d) => [d, d] as const),
  ])
  const nameOf = (d: string) => seriesDateOf.get(d) ?? d
  const dates = [...seriesDateOf.keys()]
  assertSeriesOpen(settings, dates, fields, nameOf)
  // Split unless the scope starts at the series' first booking.
  const split = bookings.some((r) => r.seriesDate < from)
  const ruleValues = { ...ruleColumns(rule), generatedUntil: horizon }
  await db.transaction(async (tx) => {
    await lockSeriesRow(tx, "reservation", series.id, reservationNotFound)
    const conflicts = await findSpaceConflicts(
      tx,
      clubId,
      fields.spaceId,
      dates,
      fields,
      { seriesId: series.id }
    )
    if (conflicts.length > 0)
      throw seriesConflictsError("reservation", conflicts.map(nameOf))
    let targetId = series.id
    if (split) {
      await endSeriesRow(tx, "reservation", series.id, addDays(from, -1))
      const [created] = await tx
        .insert(reservationSeries)
        .values({
          ...values,
          ...ruleValues,
          bookedBy: series.bookedBy,
          bookedByUserId: series.bookedByUserId,
          clubId,
        })
        .returning()
      targetId = created.id
    } else {
      await tx
        .update(reservationSeries)
        .set({ ...values, ...ruleValues })
        .where(eq(reservationSeries.id, series.id))
    }
    if (plan.remove.length > 0) {
      await tx.delete(reservation).where(
        inArray(
          reservation.id,
          plan.remove.map((r) => r.id)
        )
      )
    }
    if (plan.keep.length > 0) {
      await clearOutdatedConfirmations(
        tx,
        plan.keep.map((k) => k.id),
        values
      )
      const dateOf = new Map(scoped.map((r) => [r.id, r.date]))
      const moved = plan.keep.filter((k) => dateOf.get(k.id) !== k.date)
      if (moved.length > 0)
        await tx
          .update(reservation)
          .set(NO_CONFIRMATION)
          .where(
            inArray(
              reservation.id,
              moved.map((k) => k.id)
            )
          )
      await tx
        .update(reservation)
        .set(values)
        .where(
          inArray(
            reservation.id,
            plan.keep.map((k) => k.id)
          )
        )
    }
    await moveKeptOccurrences(tx, "reservation", plan.keep, targetId)
    if (plan.add.length > 0) {
      await tx.insert(reservation).values(
        plan.add.map((date) => ({
          ...values,
          bookedBy: series.bookedBy,
          bookedByUserId: series.bookedByUserId,
          paymentStatus: "unpaid" as const,
          clubId,
          date,
          seriesId: targetId,
          seriesDate: date,
        }))
      )
    }
  })
  return { saved: true }
}
