import { count, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import { classSeries, coachClass, coachClassAttendee } from "@/db/schema"
import { AppError } from "@/lib/errors"
import { assertSpaceBookable, findSpaceConflicts } from "@/lib/spaces.server"
import { assertCoachTeaches } from "@/lib/coaches.server"
import { assertCoachFree } from "@/lib/coach-availability.server"
import { addDays, occurrences, sameRecurrence } from "@/lib/recurrence"
import type { RecurrenceRule } from "@/lib/recurrence"
import type { SeriesScope } from "@/lib/series"
import { calendarDaysBetween } from "@/lib/tz"
import {
  classWithSeries,
  clubNow,
  updateClassRecord,
} from "@/lib/classes.server"
import type { ClubNow } from "@/lib/classes.server"
import {
  classNotFound,
  lockSeries,
  seriesClasses,
} from "@/lib/class-series.server"
import {
  deleteOccurrence,
  deleteScoped,
  endSeriesRow,
  moveKeptOccurrences,
} from "@/lib/series-store.server"
import {
  assertSeriesSize,
  planReconcile,
  planScopedDelete,
  ruleColumns,
  scopedOccurrences,
  seriesConflictsError,
  seriesHorizon,
  seriesRule,
} from "@/lib/series"

// Deleting and editing classes with a series scope ("this", "following",
// "all"), as Google Calendar does.

export type { SeriesScope } from "@/lib/series"

/**
 * Deletes a class, or with a scope its series' later classes too:
 * - this: the class; its series date becomes an exdate so filling ahead
 *   doesn't bring it back.
 * - following: this and later classes; the series ends the day before.
 * - all: every class that hasn't ended; ended ones stay as history.
 * Attendees go with their classes.
 */
export async function deleteClassRecord(
  clubId: string,
  classId: string,
  scope: SeriesScope = "this",
  now?: ClubNow
): Promise<void> {
  const found = await classWithSeries(clubId, classId)
  if (!found) return
  const { cls, series } = found
  if (!series || !cls.seriesDate) {
    await db.delete(coachClass).where(eq(coachClass.id, cls.id))
    return
  }
  const occurrence = { ...cls, seriesId: series.id, seriesDate: cls.seriesDate }
  if (scope === "this") {
    await deleteOccurrence("class", occurrence, classNotFound)
    return
  }
  const plan = planScopedDelete(
    await seriesClasses(series.id),
    occurrence,
    scope,
    now ?? (await clubNow(clubId))
  )
  await deleteScoped("class", series.id, plan, classNotFound)
}

export interface ClassSeriesEdit {
  id: string
  scope: "following" | "all"
  coachId: string
  spaceId: string
  // The edited class's date; moving it moves the series by as many days.
  date: string
  startTime: string
  durationMinutes: number
  capacity: number | null
  // The rule from the drawer. Its start is worked out here, from the scope.
  rule: RecurrenceRule
  // Classes the new rule drops are only removed once the admin confirmed.
  confirmed: boolean
}

export type SeriesEditResult =
  | { saved: true }
  | { saved: false; removedClasses: number; removedSignUps: number }

/**
 * Edits "this and following" or "all" classes of a series, as Calendar does.
 * With the same rule and days, the fields change in place on every class in
 * scope (attendees stay). Otherwise the series is split where the scope
 * starts (unless that's its first class): the old one ends the day before,
 * and the classes in scope are reconciled with the new rule. Classes it drops
 * are only removed once `confirmed`; until then their count is returned.
 */
export async function updateClassSeriesRecord(
  clubId: string,
  data: ClassSeriesEdit,
  now?: ClubNow
): Promise<SeriesEditResult> {
  const found = await classWithSeries(clubId, data.id)
  if (!found) throw classNotFound()
  const { cls, series } = found
  const fields = {
    coachId: data.coachId,
    spaceId: data.spaceId,
    startTime: data.startTime,
    durationMinutes: data.durationMinutes,
    capacity: data.capacity,
  }
  if (!series || !cls.seriesDate) {
    await updateClassRecord(clubId, { ...fields, id: cls.id, date: data.date })
    return { saved: true }
  }
  const activity = await assertSpaceBookable(clubId, fields.spaceId, "sessions")
  await assertCoachTeaches(fields.coachId, activity)
  const clock = now ?? (await clubNow(clubId))
  const classes = await seriesClasses(series.id)
  const scoped = scopedOccurrences(
    classes,
    { ...cls, seriesDate: cls.seriesDate },
    data.scope,
    clock
  )
  const from = scoped.at(0)?.seriesDate
  if (!from) return { saved: true }
  const shift = calendarDaysBetween(cls.seriesDate, data.date)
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
  const values = { ...fields, activityId: activity.id }

  if (shift === 0 && !newExdates && sameRecurrence(rule, seriesRule(series))) {
    const ids = scoped.map((c) => c.id)
    await db.transaction(async (tx) => {
      await lockSeries(tx, series.id)
      const conflicts = await findSpaceConflicts(
        tx,
        clubId,
        fields.spaceId,
        scoped.map((c) => c.date),
        fields,
        { seriesId: series.id }
      )
      if (conflicts.length > 0) {
        const byDate = new Map(scoped.map((c) => [c.date, c.seriesDate]))
        throw seriesConflictsError(
          "class",
          conflicts.map((d) => byDate.get(d) ?? d)
        )
      }
      await assertCapacityFits(tx, ids, fields.capacity)
      await assertCoachFree(
        tx,
        fields.coachId,
        scoped.map((c) => ({ ...fields, date: c.date })),
        ids
      )
      await tx.update(coachClass).set(values).where(inArray(coachClass.id, ids))
      await tx
        .update(classSeries)
        .set(values)
        .where(eq(classSeries.id, series.id))
    })
    return { saved: true }
  }

  const horizon = seriesHorizon(clock.date)
  const newDates = occurrences(rule, start, horizon)
  assertSeriesSize("class", newDates)
  const plan = planReconcile(scoped, newDates, shift)
  if (plan.remove.length > 0 && !data.confirmed) {
    return {
      saved: false,
      removedClasses: plan.remove.length,
      removedSignUps: plan.remove.reduce((n, c) => n + c.attendeeCount, 0),
    }
  }
  const seriesDateOf = new Map([
    ...plan.keep.map((k) => [k.date, k.seriesDate] as const),
    ...plan.add.map((d) => [d, d] as const),
  ])
  // Split unless the scope starts at the series' first class.
  const split = classes.some((c) => c.seriesDate < from)
  const ruleValues = { ...ruleColumns(rule), generatedUntil: horizon }
  await db.transaction(async (tx) => {
    await lockSeries(tx, series.id)
    const conflicts = await findSpaceConflicts(
      tx,
      clubId,
      fields.spaceId,
      [...seriesDateOf.keys()],
      fields,
      { seriesId: series.id }
    )
    if (conflicts.length > 0)
      throw seriesConflictsError(
        "class",
        conflicts.map((d) => seriesDateOf.get(d) ?? d)
      )
    await assertCapacityFits(
      tx,
      plan.keep.map((k) => k.id),
      fields.capacity
    )
    // The classes in scope are the ones moving, so they don't count as busy.
    await assertCoachFree(
      tx,
      fields.coachId,
      [...seriesDateOf.keys()].map((date) => ({ ...fields, date })),
      scoped.map((c) => c.id)
    )
    let targetId = series.id
    if (split) {
      await endSeriesRow(tx, "class", series.id, addDays(from, -1))
      const [created] = await tx
        .insert(classSeries)
        .values({ ...values, ...ruleValues, clubId })
        .returning()
      targetId = created.id
    } else {
      await tx
        .update(classSeries)
        .set({ ...values, ...ruleValues })
        .where(eq(classSeries.id, series.id))
    }
    if (plan.remove.length > 0) {
      await tx.delete(coachClass).where(
        inArray(
          coachClass.id,
          plan.remove.map((c) => c.id)
        )
      )
    }
    if (plan.keep.length > 0) {
      await tx
        .update(coachClass)
        .set(values)
        .where(
          inArray(
            coachClass.id,
            plan.keep.map((k) => k.id)
          )
        )
    }
    await moveKeptOccurrences(tx, "class", plan.keep, targetId)
    if (plan.add.length > 0) {
      await tx.insert(coachClass).values(
        plan.add.map((date) => ({
          ...values,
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

// Locks the classes and refuses a capacity below any one's sign-ups.
async function assertCapacityFits(
  tx: Tx,
  classIds: string[],
  capacity: number | null
): Promise<void> {
  if (classIds.length === 0) return
  await tx
    .select({ id: coachClass.id })
    .from(coachClass)
    .where(inArray(coachClass.id, classIds))
    .for("update")
  if (capacity === null) return
  const counts = await tx
    .select({ n: count() })
    .from(coachClassAttendee)
    .where(inArray(coachClassAttendee.coachClassId, classIds))
    .groupBy(coachClassAttendee.coachClassId)
  const most = Math.max(0, ...counts.map((c) => c.n))
  if (most > capacity) {
    throw new AppError(
      "errors.class.capacityBelowAttendees",
      `Ya hay ${most} clientes inscriptos. Pon una capacidad de al menos ${most}, o quita algunos primero.`
    )
  }
}
