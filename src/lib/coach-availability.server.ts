import { eq, sql } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import { club } from "@/db/schema"
import { AppError } from "@/lib/errors"
import { findOverlap } from "@/lib/reservation-overlap"
import type { TimeSlot } from "@/lib/reservation-overlap"

// A coach teaches one class at a time, in any club of the organization. Other
// clubs' classes are hidden by row-level security, so they're read through
// the `coach_busy_slots` SQL function (migration 0037, drizzle/CLAUDE.md),
// which returns only times, for the request's organization.

export interface CoachSlot extends TimeSlot {
  date: string // "YYYY-MM-DD"
}

export interface CoachClash {
  // The date asked for, and the class already there.
  date: string
  classId: string
  clubId: string
  startTime: string
  durationMinutes: number
}

interface BusySlot {
  id: string
  clubId: string
  date: string
  startTime: string
  durationMinutes: number
}

/**
 * Serializes writes for this coach until the transaction ends, so two clubs
 * saving the same coach at once can't both pass the check. Transaction-scoped,
 * so safe behind PgBouncer's transaction mode.
 */
async function lockCoach(tx: Tx, coachId: string): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${"coach:" + coachId}))`
  )
}

async function busySlots(
  tx: Tx,
  coachId: string,
  from: string,
  to: string
): Promise<BusySlot[]> {
  // Cast to text: the raw query skips drizzle's column parsers.
  const result = await tx.execute<{
    id: string
    club_id: string
    date: string
    start_time: string
    duration_minutes: number
  }>(sql`
    select class_id as id, club_id, date::text as date,
      to_char(start_time, 'HH24:MI') as start_time, duration_minutes
    from coach_busy_slots(${coachId}, ${from}::date, ${to}::date)
  `)
  return result.rows.map((r) => ({
    id: r.id,
    clubId: r.club_id,
    date: r.date,
    startTime: r.start_time,
    durationMinutes: r.duration_minutes,
  }))
}

/**
 * Locks the coach, then returns the slots they already teach at, one clash
 * per slot, in one call for a whole series. `ignoreClassIds` are the classes
 * being edited.
 */
export async function findCoachClashes(
  tx: Tx,
  coachId: string,
  slots: CoachSlot[],
  ignoreClassIds: string[] = []
): Promise<CoachClash[]> {
  if (slots.length === 0) return []
  await lockCoach(tx, coachId)
  const dates = slots.map((s) => s.date).sort()
  const ignored = new Set(ignoreClassIds)
  const busy = (
    await busySlots(tx, coachId, dates[0], dates[dates.length - 1])
  ).filter((b) => !ignored.has(b.id))
  return slots.flatMap((slot) => {
    const clash = findOverlap(
      slot,
      busy.filter((b) => b.date === slot.date)
    )
    return clash
      ? [
          {
            date: slot.date,
            classId: clash.id,
            clubId: clash.clubId,
            startTime: clash.startTime,
            durationMinutes: clash.durationMinutes,
          },
        ]
      : []
  })
}

/** Throws, naming the first clash, when the coach is busy at any slot. */
export async function assertCoachFree(
  tx: Tx,
  coachId: string,
  slots: CoachSlot[],
  ignoreClassIds: string[] = []
): Promise<void> {
  const clash = (await findCoachClashes(tx, coachId, slots, ignoreClassIds)).at(
    0
  )
  if (!clash) return
  // Club names are organization data, visible in the request's scope.
  const named = (
    await tx
      .select({ name: club.name })
      .from(club)
      .where(eq(club.id, clash.clubId))
  ).at(0)
  throw new AppError(
    "errors.coach.busy",
    `Este entrenador ya tiene una clase en ${named?.name ?? "otro club"} el ${clash.date} a las ${clash.startTime}.`,
    { classId: clash.classId, clubId: clash.clubId }
  )
}

/** The coach's classes in each club of the organization, any date. */
export async function countCoachClassesByClub(
  coachId: string
): Promise<{ clubId: string; clubName: string; classes: number }[]> {
  const result = await db.execute<{
    club_id: string
    club_name: string
    classes: number
  }>(sql`
    select b.club_id, c.name as club_name, count(*)::int as classes
    from coach_busy_slots(${coachId}, '-infinity'::date, 'infinity'::date) b
    join club c on c.id = b.club_id
    group by b.club_id, c.name
    order by c.name
  `)
  return result.rows.map((r) => ({
    clubId: r.club_id,
    clubName: r.club_name,
    classes: r.classes,
  }))
}
