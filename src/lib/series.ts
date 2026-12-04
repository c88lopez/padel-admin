import { AppError } from "@/lib/errors"
import { timeToMin } from "@/lib/reservation-overlap"
import { SERIES_HORIZON_MONTHS, addDays, addMonths } from "@/lib/recurrence"
import type { RecurrenceRule } from "@/lib/recurrence"
import { calendarDaysBetween } from "@/lib/tz"

// What every recurring thing (classes, reservations) shares, free of the
// table it lives in: the rule's columns, how far ahead occurrences exist, the
// errors a series write refuses with, and which occurrences an edit covers.

// What a series is of, for its error codes and wording.
export type SeriesKind = "class" | "reservation"

// What a series' occurrences are called. Both are feminine, so the rest of
// the wording ("esta y las siguientes") fits either.
export const SERIES_NOUNS: Record<SeriesKind, { one: string; many: string }> = {
  class: { one: "clase", many: "clases" },
  reservation: { one: "reserva", many: "reservas" },
}

// Most occurrences one request creates (a daily series' first year fits).
const MAX_SERIES_OCCURRENCES = 400
// Conflicting dates named in the error before "and n more".
const CONFLICT_DATES_SHOWN = 3

// Which occurrences of a series an edit or delete applies to, as in Calendar.
export type SeriesScope = "this" | "following" | "all"

export function seriesHorizon(today: string): string {
  return addMonths(today, SERIES_HORIZON_MONTHS)
}

// The rule as a series table stores it (src/db/schema/recurrence.ts).
export interface RuleColumns {
  frequency: RecurrenceRule["frequency"]
  repeatInterval: number
  weekdays: RecurrenceRule["weekdays"]
  monthlyBy: RecurrenceRule["monthlyBy"]
  startDate: string
  until: string | null
  occurrenceCount: number | null
  exdates: string[]
}

// The rule keeps the RRULE names (interval, count); the columns spell them out.
export function seriesRule(row: RuleColumns): RecurrenceRule {
  return {
    frequency: row.frequency,
    interval: row.repeatInterval,
    weekdays: row.weekdays,
    monthlyBy: row.monthlyBy,
    startDate: row.startDate,
    until: row.until,
    count: row.occurrenceCount,
    exdates: row.exdates,
  }
}

export function ruleColumns(rule: RecurrenceRule): RuleColumns {
  return {
    frequency: rule.frequency,
    repeatInterval: rule.interval,
    weekdays: rule.weekdays,
    monthlyBy: rule.monthlyBy,
    startDate: rule.startDate,
    until: rule.until,
    occurrenceCount: rule.count,
    exdates: rule.exdates,
  }
}

// Refuses a series over some of its dates, naming the first few; `all` lists
// every one, for the drawer to resend them as exdates. `code` gets a "More"
// suffix when some dates go unnamed.
function seriesDatesError(
  code: string,
  seriesDates: string[],
  message: (dates: string) => string,
  advice: string
): AppError {
  const more = seriesDates.length - CONFLICT_DATES_SHOWN
  const dates = seriesDates.slice(0, CONFLICT_DATES_SHOWN).join(", ")
  const all = seriesDates.join(",")
  if (more > 0) {
    return new AppError(
      `${code}More`,
      `${message(`${dates} y ${more} fechas más`)}. ${advice}`,
      { dates, count: more, all }
    )
  }
  return new AppError(code, `${message(dates)}. ${advice}`, { dates, all })
}

// The series dates on which the space is taken.
export function seriesConflictsError(
  kind: SeriesKind,
  seriesDates: string[]
): AppError {
  return seriesDatesError(
    `errors.${kind}.seriesConflicts`,
    seriesDates,
    (dates) => `El espacio está ocupado a esa hora el ${dates}`,
    "Omite esas fechas, o elige otra hora u otro espacio."
  )
}

// The series dates on which the club is closed at that time.
export function seriesClosedError(
  kind: SeriesKind,
  seriesDates: string[]
): AppError {
  return seriesDatesError(
    `errors.${kind}.seriesClosed`,
    seriesDates,
    (dates) => `El club está cerrado a esa hora el ${dates}`,
    "Omite esas fechas, o elige otra hora."
  )
}

export function assertSeriesSize(kind: SeriesKind, dates: string[]): void {
  if (dates.length === 0)
    throw new AppError(
      `errors.${kind}.seriesEmpty`,
      "Esta repetición no da ninguna fecha en los próximos 12 meses. Cambia el inicio o el final."
    )
  if (dates.length > MAX_SERIES_OCCURRENCES) {
    throw new AppError(
      `errors.${kind}.seriesTooLong`,
      `Son más de ${MAX_SERIES_OCCURRENCES} ${SERIES_NOUNS[kind].many} de una vez. Elige una serie más corta.`
    )
  }
}

/**
 * True once the occurrence is over at `now` (the club's wall clock), also
 * for one that runs past midnight.
 */
export function occurrenceEnded(
  date: string,
  startTime: string,
  durationMinutes: number,
  now: { date: string; time: string }
): boolean {
  const end =
    calendarDaysBetween(now.date, date) * 1440 +
    timeToMin(startTime) +
    durationMinutes
  return end <= timeToMin(now.time)
}

export interface SeriesOccurrenceRef {
  id: string
  // The date the rule gave it: its identity in the series.
  seriesDate: string
  // Where it actually is (moved on its own, it differs from seriesDate).
  date: string
}

// The occurrences a scope covers: this one and every later one, or for "all"
// every one that hasn't ended (ended ones are history and stay as they were).
export function scopedOccurrences<
  T extends SeriesOccurrenceRef & {
    startTime: string
    durationMinutes: number
  },
>(
  occurrences: T[],
  from: SeriesOccurrenceRef,
  scope: "following" | "all",
  now: { date: string; time: string }
): T[] {
  return scope === "following"
    ? occurrences.filter((o) => o.seriesDate >= from.seriesDate)
    : occurrences.filter(
        (o) => !occurrenceEnded(o.date, o.startTime, o.durationMinutes, now)
      )
}

export interface ReconcilePlan<T> {
  // Occurrences that stay, with the series date and date they move to.
  keep: { id: string; seriesDate: string; date: string }[]
  remove: T[]
  // Rule dates that get a new occurrence.
  add: string[]
}

/**
 * Matches a series' occurrences to its new rule's dates. Each one is shifted
 * by `shiftDays` (the series moved to other days); one that lands on a rule
 * date stays (with what hangs off it, like attendees), the rest are removed,
 * and uncovered dates get new ones. One moved on its own keeps its offset
 * from its series date.
 */
export function planReconcile<T extends SeriesOccurrenceRef>(
  occurrences: T[],
  newDates: string[],
  shiftDays: number
): ReconcilePlan<T> {
  const open = new Set(newDates)
  const keep: ReconcilePlan<T>["keep"] = []
  const remove: T[] = []
  for (const o of occurrences) {
    const seriesDate = addDays(o.seriesDate, shiftDays)
    if (open.delete(seriesDate)) {
      keep.push({ id: o.id, seriesDate, date: addDays(o.date, shiftDays) })
    } else {
      remove.push(o)
    }
  }
  return { keep, remove, add: newDates.filter((d) => open.has(d)) }
}

/**
 * What deleting "following" or "all" from an occurrence does: the
 * occurrences it removes (see scopedOccurrences), and the date the series
 * then ends on, or null when it keeps none and is deleted.
 */
export function planScopedDelete<
  T extends SeriesOccurrenceRef & {
    startTime: string
    durationMinutes: number
  },
>(
  occurrences: T[],
  from: SeriesOccurrenceRef,
  scope: "following" | "all",
  now: { date: string; time: string }
): { remove: T[]; until: string | null } {
  const remove = scopedOccurrences(occurrences, from, scope, now)
  const removed = new Set(remove.map((o) => o.id))
  const kept = occurrences.filter((o) => !removed.has(o.id))
  if (kept.length === 0) return { remove, until: null }
  return {
    remove,
    until:
      scope === "following"
        ? addDays(from.seriesDate, -1)
        : (kept.at(-1)?.seriesDate ?? null),
  }
}
