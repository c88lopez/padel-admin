import { and, eq, inArray, lt } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import {
  classSeries,
  coachClass,
  reservation,
  reservationSeries,
} from "@/db/schema"
import type { AppError } from "@/lib/errors"
import { logger } from "@/lib/logger.server"
import { addDays, occurrences } from "@/lib/recurrence"
import { seriesRule } from "@/lib/series"
import type { SeriesKind } from "@/lib/series"

// The series writes every series table shares (class and reservation series),
// over its own pair of tables: the series and the rows of its occurrences.

type SeriesTable = typeof classSeries | typeof reservationSeries
type OccurrenceTable = typeof coachClass | typeof reservation

const TABLES = {
  class: { series: classSeries, occurrence: coachClass },
  reservation: { series: reservationSeries, occurrence: reservation },
} satisfies Record<
  SeriesKind,
  { series: SeriesTable; occurrence: OccurrenceTable }
>

type SeriesRow<K extends SeriesKind> =
  (typeof TABLES)[K]["series"]["$inferSelect"]

// Locks a series row for the rest of the transaction, so its writes (and
// filling it ahead) run one at a time.
export async function lockSeriesRow<K extends SeriesKind>(
  tx: Tx,
  kind: K,
  seriesId: string,
  notFound: () => AppError
): Promise<SeriesRow<K>> {
  const table: SeriesTable = TABLES[kind].series
  const rows = await tx
    .select()
    .from(table)
    .where(eq(table.id, seriesId))
    .for("update")
  const series = rows.at(0)
  if (!series) throw notFound()
  return series
}

// Ends a series after `until`, or deletes it when it keeps no occurrence.
export async function endSeriesRow(
  tx: Tx,
  kind: SeriesKind,
  seriesId: string,
  until: string | null
): Promise<void> {
  const table = TABLES[kind].series
  if (until === null) {
    await tx.delete(table).where(eq(table.id, seriesId))
    return
  }
  await tx
    .update(table)
    .set({ until, occurrenceCount: null })
    .where(eq(table.id, seriesId))
}

/**
 * Deletes one occurrence and keeps its series date as an exdate, so filling
 * ahead doesn't bring it back.
 */
export async function deleteOccurrence(
  kind: SeriesKind,
  occurrence: { id: string; seriesId: string; seriesDate: string },
  notFound: () => AppError
): Promise<void> {
  const { series, occurrence: table } = TABLES[kind]
  await db.transaction(async (tx) => {
    await tx.delete(table).where(eq(table.id, occurrence.id))
    const locked = await lockSeriesRow(tx, kind, occurrence.seriesId, notFound)
    await tx
      .update(series)
      .set({
        exdates: [...new Set([...locked.exdates, occurrence.seriesDate])],
      })
      .where(eq(series.id, occurrence.seriesId))
  })
}

/** Deletes a series' occurrences and ends it (see planScopedDelete). */
export async function deleteScoped(
  kind: SeriesKind,
  seriesId: string,
  plan: { remove: { id: string }[]; until: string | null },
  notFound: () => AppError
): Promise<void> {
  const table = TABLES[kind].occurrence
  await db.transaction(async (tx) => {
    await lockSeriesRow(tx, kind, seriesId, notFound)
    if (plan.remove.length > 0) {
      await tx.delete(table).where(
        inArray(
          table.id,
          plan.remove.map((o) => o.id)
        )
      )
    }
    await endSeriesRow(tx, kind, seriesId, plan.until)
  })
}

/**
 * Moves the occurrences an edit keeps to their new series and dates. Their
 * series dates are cleared first: moving every occurrence a week on would
 * otherwise collide with the next one's (unique per series) mid-update.
 */
export async function moveKeptOccurrences(
  tx: Tx,
  kind: SeriesKind,
  keep: { id: string; seriesDate: string; date: string }[],
  seriesId: string
): Promise<void> {
  if (keep.length === 0) return
  const table = TABLES[kind].occurrence
  await tx
    .update(table)
    .set({ seriesDate: null })
    .where(
      inArray(
        table.id,
        keep.map((k) => k.id)
      )
    )
  for (const k of keep) {
    await tx
      .update(table)
      .set({ seriesId, seriesDate: k.seriesDate, date: k.date })
      .where(eq(table.id, k.id))
  }
}

export interface FillAhead<K extends SeriesKind> {
  kind: K
  clubId: string
  horizon: string
  // The dates to skip (and keep as exdates): their space is taken, say.
  skipped: (tx: Tx, series: SeriesRow<K>, dates: string[]) => Promise<string[]>
  // Creates the occurrences on these dates.
  insert: (tx: Tx, series: SeriesRow<K>, dates: string[]) => Promise<void>
}

/**
 * Tops up the club's series of a kind with occurrences up to `horizon`, so
 * series that never end keep going. A skipped date is kept in the series'
 * exdates.
 */
export async function fillAhead<K extends SeriesKind>({
  kind,
  clubId,
  horizon,
  skipped,
  insert,
}: FillAhead<K>): Promise<void> {
  const table: SeriesTable = TABLES[kind].series
  const due = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.clubId, clubId), lt(table.generatedUntil, horizon)))
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      // Locked so concurrent page loads fill each series once.
      const rows = await tx
        .select()
        .from(table)
        .where(eq(table.id, id))
        .for("update")
      const series = rows.at(0) as SeriesRow<K> | undefined
      if (!series || series.generatedUntil >= horizon) return
      const dates = occurrences(
        seriesRule(series),
        addDays(series.generatedUntil, 1),
        horizon
      )
      const skip = await skipped(tx, series, dates)
      const created = dates.filter((date) => !skip.includes(date))
      if (created.length > 0) await insert(tx, series, created)
      if (skip.length > 0) {
        logger.warn(
          { clubId, kind, seriesId: series.id, dates: skip },
          "series dates skipped while filling ahead"
        )
      }
      await tx
        .update(table)
        .set({
          generatedUntil: horizon,
          exdates: [...series.exdates, ...skip],
        })
        .where(eq(table.id, series.id))
    })
  }
}
