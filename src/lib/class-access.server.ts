import { and, eq, gte, isNull, ne, or } from "drizzle-orm"
import { db } from "@/db"
import { coachClass } from "@/db/schema"
import { classWithSeries, clubToday } from "@/lib/classes.server"
import { AppError } from "@/lib/errors"
import type { SeriesScope } from "@/lib/series"

// Who may write classes: staff with `classes:manage` write every coach's, a
// Coach with `ownClasses:manage` only its own coach's (user.coach_id). The
// writer comes from requireClassWriter (auth.server.ts).

export interface ClassWriter {
  clubId: string
  // The coach whose classes the user is limited to; null for every coach's.
  ownCoachId: string | null
}

function notOwn(): AppError {
  return new AppError(
    "errors.class.notOwn",
    "Solo puedes gestionar tus propias clases."
  )
}

/** Refuses giving a class to a coach other than the writer's own. */
export function assertAssignsOwnCoach(
  writer: ClassWriter,
  coachId: string
): void {
  if (writer.ownCoachId !== null && coachId !== writer.ownCoachId) {
    throw notOwn()
  }
}

/**
 * Refuses a write on a class, or with a scope on its series' classes too,
 * unless they're all the writer's own coach's. A series' class can have been
 * given to another coach on its own, so every class in scope is checked. A
 * missing class passes, for the write to report it.
 */
export async function assertOwnsClasses(
  writer: ClassWriter,
  classId: string,
  scope: SeriesScope,
  today?: string
): Promise<void> {
  const { clubId, ownCoachId } = writer
  if (ownCoachId === null) return
  const found = await classWithSeries(clubId, classId)
  if (!found) return
  const { cls, series } = found
  if (cls.coachId !== ownCoachId) throw notOwn()
  if (scope === "this" || !series || !cls.seriesDate) return
  if (series.coachId !== ownCoachId) throw notOwn()
  // "all" leaves classes that have ended alone; today's are checked anyway.
  const inScope =
    scope === "following"
      ? gte(coachClass.seriesDate, cls.seriesDate)
      : gte(coachClass.date, today ?? (await clubToday(clubId)))
  const others = await db
    .select({ id: coachClass.id })
    .from(coachClass)
    .where(
      and(
        eq(coachClass.seriesId, series.id),
        eq(coachClass.clubId, clubId),
        inScope,
        or(isNull(coachClass.coachId), ne(coachClass.coachId, ownCoachId))
      )
    )
    .limit(1)
  if (others.length > 0) throw notOwn()
}
