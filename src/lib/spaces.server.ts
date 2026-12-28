import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import { coach, coachClass, reservation, space } from "@/db/schema"
import { AppError } from "@/lib/errors"
import {
  listActivityRecords,
  primaryActivityFor,
} from "@/lib/activities.server"
import type { ActivityRecord } from "@/lib/activities.server"
import { activityProvides, getTemplate } from "@/lib/activities/templates"
import type { BlockKey } from "@/lib/activities/templates"
import { defaultSpaceName } from "@/lib/activities/spaces"
import { findOverlap } from "@/lib/reservation-overlap"
import type { TimeSlot } from "@/lib/reservation-overlap"
import { endTime } from "@/lib/classes"

// Pure data-access helpers for spaces (no auth). Kept in a server-only module so
// the Postgres driver (`pg`) never leaks into the client bundle. Shared by the
// TanStack server functions in spaces.functions.ts (which add session/permission
// checks) and by club provisioning/seeding.

export interface SpaceRecord {
  id: string
  name: string
  // The kind of space (src/lib/activities/spaces.ts): "court", "studio", …
  type: string
  indoor: boolean
  active: boolean
  // Numbered per activity: Court 1–6 and Studio 1 can coexist.
  sortOrder: number
  activityId: string | null
}

export interface CreateSpaceInput {
  activityId: string
  // Defaults to the activity's first allowed type.
  type?: string
  indoor: boolean
  active: boolean
}

export interface UpdateSpaceInput {
  id: string
  name?: string
  type?: string
  indoor?: boolean
  active?: boolean
}

const spaceColumns = {
  id: space.id,
  name: space.name,
  type: space.type,
  indoor: space.indoor,
  active: space.active,
  sortOrder: space.sortOrder,
  activityId: space.activityId,
}

function toRecord(row: SpaceRecord): SpaceRecord {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    indoor: row.indoor,
    active: row.active,
    sortOrder: row.sortOrder,
    activityId: row.activityId,
  }
}

// The activity unassigned (pre-activity) spaces belong to.
async function bookingsActivityId(clubId: string): Promise<string | null> {
  return (await primaryActivityFor(clubId, "bookings"))?.id ?? null
}

/**
 * Idempotent: links spaces without an activity to the club's bookings
 * activity. Covers databases baselined without running migration 0012's
 * backfill.
 */
export async function linkUnassignedSpaces(clubId: string): Promise<void> {
  const activityId = await bookingsActivityId(clubId)
  if (!activityId) return
  await db
    .update(space)
    .set({ activityId })
    .where(and(eq(space.clubId, clubId), isNull(space.activityId)))
}

export async function listSpaceRecords(clubId: string): Promise<SpaceRecord[]> {
  await linkUnassignedSpaces(clubId)
  const rows = await db
    .select(spaceColumns)
    .from(space)
    .where(eq(space.clubId, clubId))
    .orderBy(asc(space.sortOrder), asc(space.name))
  return rows.map(toRecord)
}

/** Ids of the club's active activities that provide a block. */
export async function activityIdsProviding(
  clubId: string,
  block: BlockKey
): Promise<string[]> {
  return (await listActivityRecords(clubId))
    .filter((a) => activityProvides(a, block))
    .map((a) => a.id)
}

// The club's activity, which must have spaces at all.
async function activityWithSpaces(
  clubId: string,
  activityId: string
): Promise<ActivityRecord> {
  const found = (await listActivityRecords(clubId)).find(
    (a) => a.id === activityId
  )
  if (!found || !getTemplate(found.templateKey)?.spaces) {
    throw new AppError("errors.activity.notFound", "Actividad no encontrada.")
  }
  return found
}

function assertTypeAllowed(activity: ActivityRecord, type: string): void {
  const allowed: readonly string[] =
    getTemplate(activity.templateKey)?.spaces?.types ?? []
  if (!allowed.includes(type))
    throw new AppError(
      "errors.space.wrongType",
      "Esa actividad no usa este tipo de espacio."
    )
}

// Next number within the activity, so new spaces append ("Court 7").
async function nextSortOrder(
  clubId: string,
  activityId: string
): Promise<number> {
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${space.sortOrder}), 0)::int` })
    .from(space)
    .where(and(eq(space.clubId, clubId), eq(space.activityId, activityId)))
  return max + 1
}

export async function createSpaceRecord(
  clubId: string,
  data: CreateSpaceInput
): Promise<SpaceRecord> {
  const activity = await activityWithSpaces(clubId, data.activityId)
  const type =
    data.type ?? getTemplate(activity.templateKey)?.spaces?.types[0] ?? ""
  assertTypeAllowed(activity, type)
  const sortOrder = await nextSortOrder(clubId, activity.id)
  const [created] = await db
    .insert(space)
    .values({
      clubId,
      activityId: activity.id,
      type,
      name: defaultSpaceName(type, sortOrder),
      indoor: data.indoor,
      active: data.active,
      sortOrder,
    })
    .returning()
  return toRecord(created)
}

export async function updateSpaceRecord(
  clubId: string,
  data: UpdateSpaceInput
): Promise<SpaceRecord> {
  const set: Omit<UpdateSpaceInput, "id"> = {}
  if (data.name !== undefined) set.name = data.name
  if (data.indoor !== undefined) set.indoor = data.indoor
  if (data.active !== undefined) set.active = data.active
  if (data.type !== undefined) {
    const rows = await db
      .select({ activityId: space.activityId })
      .from(space)
      .where(and(eq(space.id, data.id), eq(space.clubId, clubId)))
      .limit(1)
    const current = rows.at(0)
    if (!current?.activityId) throw new Error("Space not found.")
    assertTypeAllowed(
      await activityWithSpaces(clubId, current.activityId),
      data.type
    )
    set.type = data.type
  }
  const updated = await db
    .update(space)
    .set(set)
    .where(and(eq(space.id, data.id), eq(space.clubId, clubId)))
    .returning()
  if (updated.length === 0) throw new Error("Space not found.")
  return toRecord(updated[0])
}

export interface SpaceUsage {
  reservations: number
  classes: number
}

// How many reservations / classes still reference a space — used to block
// deleting a space that's in use.
export async function countSpaceUsageRecord(
  clubId: string,
  spaceId: string
): Promise<SpaceUsage> {
  const [res] = await db
    .select({ value: count() })
    .from(reservation)
    .where(
      and(eq(reservation.clubId, clubId), eq(reservation.spaceId, spaceId))
    )
  const [cls] = await db
    .select({ value: count() })
    .from(coachClass)
    .where(and(eq(coachClass.clubId, clubId), eq(coachClass.spaceId, spaceId)))
  return { reservations: res.value, classes: cls.value }
}

export async function deleteSpaceRecord(
  clubId: string,
  spaceId: string
): Promise<{ id: string }> {
  const usage = await countSpaceUsageRecord(clubId, spaceId)
  if (usage.reservations > 0 || usage.classes > 0) {
    throw new Error("SPACE_IN_USE")
  }
  await db
    .delete(space)
    .where(and(eq(space.id, spaceId), eq(space.clubId, clubId)))
  return { id: spaceId }
}

/**
 * Ensures a space exists in this club, is active, and belongs to an active
 * activity that provides the block it's used for (a reservation needs
 * "bookings", a class "sessions"). Throws otherwise, else returns that
 * activity. Used by reservation and class writes before persisting.
 */
export async function assertSpaceBookable(
  clubId: string,
  spaceId: string,
  block: BlockKey
): Promise<ActivityRecord> {
  const rows = await db
    .select({ active: space.active, activityId: space.activityId })
    .from(space)
    .where(and(eq(space.id, spaceId), eq(space.clubId, clubId)))
    .limit(1)
  const row = rows.at(0)
  if (!row)
    throw new AppError(
      "errors.space.gone",
      "Ese espacio ya no existe. Elige otro."
    )
  if (!row.active)
    throw new AppError(
      "errors.space.inactive",
      "Ese espacio está inactivo. Elige otro."
    )
  // Spaces from before activities belong to the bookings activity, which
  // linkUnassignedSpaces sets on the next read.
  const activityId = row.activityId ?? (await bookingsActivityId(clubId))
  const activity = (await listActivityRecords(clubId)).find(
    (a) => a.id === activityId
  )
  if (!activity || !activityProvides(activity, block)) {
    throw new AppError(
      "errors.space.wrongActivity",
      "Ese espacio no se puede usar para esto. Elige otro."
    )
  }
  return activity
}

export interface SpaceSlot {
  spaceId: string
  date: string // "YYYY-MM-DD"
  startTime: string // "HH:MM"
  durationMinutes: number
}

export interface SpaceConflict {
  kind: "reservation" | "class"
  startTime: string
  durationMinutes: number
  // Who has it: the reservation's customer, or the class's coach (if any).
  who: string | null
}

/**
 * Serializes the bookings and classes written on a space until the
 * transaction ends, so two at once can't both find it free. One lock for
 * every date: a series would need hundreds. Transaction-scoped, so safe
 * behind PgBouncer's transaction mode. Taken after a series' row and before
 * a class's row or a coach's lock, always, so writes can't deadlock.
 */
async function lockSpace(tx: Tx, spaceId: string): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${"space:" + spaceId}))`
  )
}

// Reservations and classes on the spaces on the given dates.
async function spaceOccupants(
  on: Tx | typeof db,
  clubId: string,
  spaceIds: string[],
  dates: string[]
) {
  const reservations = await on
    .select({
      id: reservation.id,
      spaceId: reservation.spaceId,
      date: reservation.date,
      startTime: reservation.startTime,
      durationMinutes: reservation.durationMinutes,
      who: reservation.customerName,
      seriesId: reservation.seriesId,
    })
    .from(reservation)
    .where(
      and(
        eq(reservation.clubId, clubId),
        inArray(reservation.spaceId, spaceIds),
        inArray(reservation.date, dates)
      )
    )
  const classes = await on
    .select({
      id: coachClass.id,
      spaceId: coachClass.spaceId,
      date: coachClass.date,
      startTime: coachClass.startTime,
      durationMinutes: coachClass.durationMinutes,
      who: coach.name,
      seriesId: coachClass.seriesId,
    })
    .from(coachClass)
    .leftJoin(coach, eq(coach.id, coachClass.coachId))
    .where(
      and(
        eq(coachClass.clubId, clubId),
        inArray(coachClass.spaceId, spaceIds),
        inArray(coachClass.date, dates)
      )
    )
  return { reservations, classes }
}

/**
 * What already occupies a space at that time, if anything: a reservation or
 * a class. A space holds one thing at a time, whichever kind. `ignore` is the
 * row being edited.
 */
async function findSpaceConflict(
  tx: Tx,
  clubId: string,
  slot: SpaceSlot,
  ignore: { reservationId?: string; classId?: string } = {}
): Promise<SpaceConflict | undefined> {
  const { reservations, classes } = await spaceOccupants(
    tx,
    clubId,
    [slot.spaceId],
    [slot.date]
  )
  const booked = findOverlap(slot, reservations, ignore.reservationId)
  if (booked) return { kind: "reservation", ...booked }
  const taught = findOverlap(slot, classes, ignore.classId)
  if (taught) return { kind: "class", ...taught }
  return undefined
}

/**
 * Locks the space, then returns the dates on which it's taken at that time
 * (see findSpaceConflict), in one pair of queries for a whole series. `ignore.seriesId` leaves out the
 * series' own classes or bookings, for edits that move them.
 */
export async function findSpaceConflicts(
  tx: Tx,
  clubId: string,
  spaceId: string,
  dates: string[],
  slot: TimeSlot,
  ignore: { seriesId?: string } = {}
): Promise<string[]> {
  if (dates.length === 0) return []
  await lockSpace(tx, spaceId)
  const { reservations, classes } = await spaceOccupants(
    tx,
    clubId,
    [spaceId],
    dates
  )
  const occupants = [...reservations, ...classes].filter(
    (o) => !ignore.seriesId || o.seriesId !== ignore.seriesId
  )
  return dates.filter((date) =>
    findOverlap(
      slot,
      occupants.filter((o) => o.date === date)
    )
  )
}

/** What occupies each space on a date: its bookings' and classes' times. */
export async function occupiedSlots(
  clubId: string,
  spaceIds: string[],
  date: string
): Promise<Map<string, TimeSlot[]>> {
  const busy = new Map<string, TimeSlot[]>(spaceIds.map((id) => [id, []]))
  if (spaceIds.length === 0) return busy
  const { reservations, classes } = await spaceOccupants(db, clubId, spaceIds, [
    date,
  ])
  for (const o of [...reservations, ...classes])
    if (o.spaceId) busy.get(o.spaceId)?.push(o)
  return busy
}

/**
 * Locks the space and throws when it's taken at that time (see
 * findSpaceConflict). Goes in the transaction that then writes there.
 */
export async function assertSpaceFree(
  tx: Tx,
  clubId: string,
  slot: SpaceSlot,
  ignore: { reservationId?: string; classId?: string } = {}
): Promise<void> {
  await lockSpace(tx, slot.spaceId)
  const conflict = await findSpaceConflict(tx, clubId, slot, ignore)
  if (!conflict) return
  const start = conflict.startTime
  const end = endTime(conflict.startTime, conflict.durationMinutes)
  if (conflict.kind === "reservation") {
    throw new AppError(
      "errors.reservation.conflict",
      `Ese espacio ya está reservado ${start}–${end} (${conflict.who ?? ""}). Elige otra hora o espacio.`
    )
  }
  throw new AppError(
    "errors.space.classConflict",
    `Hay una clase en ese espacio ${start}–${end}. Elige otra hora o espacio.`
  )
}

/**
 * Gives an activity its default spaces (e.g. four padel courts, one pilates
 * studio) when it has none. Runs when a club gets the activity: on club
 * creation and seeding, and when the app's owners first enable it.
 */
export async function seedActivitySpaces(
  clubId: string,
  activityId: string
): Promise<void> {
  const activity = await activityWithSpaces(clubId, activityId)
  const spaces = getTemplate(activity.templateKey)?.spaces
  if (!spaces) return
  // Pre-activity spaces count as the bookings activity's own.
  await linkUnassignedSpaces(clubId)
  const existing = await db
    .select({ id: space.id })
    .from(space)
    .where(and(eq(space.clubId, clubId), eq(space.activityId, activityId)))
    .limit(1)
  if (existing.length > 0) return
  const [type] = spaces.types
  await db.insert(space).values(
    Array.from({ length: spaces.defaultCount }, (_, i) => ({
      clubId,
      activityId,
      type,
      name: defaultSpaceName(type, i + 1),
      indoor: true,
      active: true,
      sortOrder: i + 1,
    }))
  )
}

/** Default spaces for every activity of a new club (see seedActivitySpaces). */
export async function seedDefaultSpaces(clubId: string): Promise<void> {
  for (const activity of await listActivityRecords(clubId)) {
    if (getTemplate(activity.templateKey)?.spaces) {
      await seedActivitySpaces(clubId, activity.id)
    }
  }
}
