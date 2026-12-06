import { and, asc, eq, inArray, ne, notInArray } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import { coach, coachActivity, user } from "@/db/schema"
import type { Coach } from "@/db/schema"
import { AppError } from "@/lib/errors"
import { organizationScope } from "@/lib/organization-scope.server"
import { listActivityRecords } from "@/lib/activities.server"
import { activityProvides } from "@/lib/activities/templates"
import { hasPhoneDigits, phoneKey } from "@/lib/person-keys"
import { countCoachClassesByClub } from "@/lib/coach-availability.server"

// Data access for the organization's coaches and the activities they teach
// (no auth). Coaches are shared by the organization's clubs; their classes
// stay club-scoped. Server-only so the Postgres driver stays out of the
// client bundle; wrapped by coaches.functions.ts and used by class writes.

type Executor = typeof db | Tx

export interface CoachRecord extends Omit<Coach, "phoneKey"> {
  // Templates the coach can teach (`padel`, `pilates`), including ones the
  // active club doesn't run.
  templateKeys: string[]
}

// A listed coach, and whether they have a login (user.coach_id).
export type CoachListRecord = CoachRecord & { hasAccount: boolean }

export interface CoachInput {
  name: string
  phone: string
  birthDate?: string | null
  // Omitted: the club's only activity with classes (create) or unchanged
  // (update).
  templateKeys?: string[]
}

const PHONE_UNIQUE = "coach_organization_id_phone_key_unique"

// The club's active activities that run classes, as templates: the ones a
// coach can be given from this club.
async function teachableTemplateKeys(clubId: string): Promise<string[]> {
  return (await listActivityRecords(clubId))
    .filter((a) => activityProvides(a, "sessions"))
    .map((a) => a.templateKey)
}

/**
 * The templates to give a coach: the requested ones, which must all run
 * classes in this club, or when omitted the club's only such activity.
 */
async function resolveTemplateKeys(
  clubId: string,
  requested: string[] | undefined
): Promise<string[]> {
  const teachable = await teachableTemplateKeys(clubId)
  if (requested === undefined) {
    if (teachable.length === 1) return teachable
    throw new AppError(
      "errors.coach.activityRequired",
      "Elige al menos una actividad que enseñe este entrenador."
    )
  }
  const unique = [...new Set(requested)]
  if (unique.length === 0)
    throw new AppError(
      "errors.coach.activityRequired",
      "Elige al menos una actividad que enseñe este entrenador."
    )
  if (unique.some((key) => !teachable.includes(key))) {
    throw new AppError("errors.activity.notFound", "Actividad no encontrada.")
  }
  return unique
}

// Refuses a phone without digits, or one another coach of the organization
// already has.
async function assertPhoneFree(
  executor: Executor,
  organizationId: string,
  phone: string,
  exceptId?: string
): Promise<void> {
  if (!hasPhoneDigits(phone))
    throw new AppError(
      "errors.coach.phoneInvalid",
      "El teléfono tiene que tener números."
    )
  const rows = await executor
    .select({ id: coach.id, name: coach.name })
    .from(coach)
    .where(
      and(
        eq(coach.organizationId, organizationId),
        eq(coach.phoneKey, phoneKey(phone)),
        exceptId ? ne(coach.id, exceptId) : undefined
      )
    )
    .limit(1)
  const taken = rows.at(0)
  if (taken) throw phoneTaken(taken)
}

function phoneTaken(taken: { id: string; name: string }): AppError {
  return new AppError(
    "errors.coach.phoneTaken",
    `Ya existe un entrenador con ese teléfono: ${taken.name}.`,
    { coachId: taken.id }
  )
}

// A save that lost a race to the unique index gets the same message.
async function rethrowPhoneTaken(
  error: unknown,
  organizationId: string,
  phone: string
): Promise<never> {
  const cause = (error as { cause?: { constraint?: string } }).cause
  if (cause?.constraint === PHONE_UNIQUE)
    await assertPhoneFree(db, organizationId, phone)
  throw error
}

async function templateKeysOf(
  executor: Executor,
  coachIds: string[]
): Promise<Map<string, string[]>> {
  const byCoach = new Map<string, string[]>()
  if (coachIds.length === 0) return byCoach
  const links = await executor
    .select()
    .from(coachActivity)
    .where(inArray(coachActivity.coachId, coachIds))
    .orderBy(asc(coachActivity.templateKey))
  for (const l of links)
    byCoach.set(l.coachId, [...(byCoach.get(l.coachId) ?? []), l.templateKey])
  return byCoach
}

function toRecord(row: Coach, templateKeys: string[]): CoachRecord {
  const { phoneKey: _key, ...rest } = row
  return { ...rest, templateKeys }
}

/**
 * The organization's coaches, with the templates they teach and whether they
 * have a login.
 */
export async function listCoachRecords(): Promise<CoachListRecord[]> {
  const rows = await db
    .select({ coach, accountId: user.id })
    .from(coach)
    .leftJoin(user, eq(user.coachId, coach.id))
    .where(eq(coach.organizationId, organizationScope()))
    .orderBy(asc(coach.name))
  const keys = await templateKeysOf(
    db,
    rows.map((r) => r.coach.id)
  )
  return rows.map((r) => ({
    ...toRecord(r.coach, keys.get(r.coach.id) ?? []),
    hasAccount: r.accountId !== null,
  }))
}

/**
 * The organization's coach, read in the request's scope: foreign keys ignore
 * row-level security, so every write that takes a coach id checks it here
 * first.
 */
export async function requireOrganizationCoach(
  coachId: string,
  executor: Executor = db
): Promise<Coach> {
  const rows = await executor
    .select()
    .from(coach)
    .where(
      and(eq(coach.id, coachId), eq(coach.organizationId, organizationScope()))
    )
    .limit(1)
  const row = rows.at(0)
  if (!row)
    throw new AppError(
      "errors.coach.notFound",
      "Ese entrenador ya no existe. Elige otro."
    )
  return row
}

export async function createCoachRecord(
  clubId: string,
  data: CoachInput
): Promise<CoachRecord> {
  const organizationId = organizationScope()
  const templateKeys = await resolveTemplateKeys(clubId, data.templateKeys)
  await assertPhoneFree(db, organizationId, data.phone)
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(coach)
        .values({
          name: data.name,
          phone: data.phone,
          birthDate: data.birthDate ?? null,
          organizationId,
        })
        .returning()
      await tx.insert(coachActivity).values(
        templateKeys.map((templateKey) => ({
          coachId: created.id,
          templateKey,
          organizationId,
        }))
      )
      return toRecord(created, templateKeys)
    })
  } catch (error) {
    return rethrowPhoneTaken(error, organizationId, data.phone)
  }
}

/**
 * Edits a coach for every club of the organization. Only the templates this
 * club can give are replaced, so ones it doesn't run (pilates, edited from a
 * padel-only club) stay.
 */
export async function updateCoachRecord(
  clubId: string,
  data: CoachInput & { id: string }
): Promise<CoachRecord | undefined> {
  const organizationId = organizationScope()
  const templateKeys =
    data.templateKeys === undefined
      ? undefined
      : await resolveTemplateKeys(clubId, data.templateKeys)
  const teachable = await teachableTemplateKeys(clubId)
  await assertPhoneFree(db, organizationId, data.phone, data.id)
  try {
    return await db.transaction(async (tx) => {
      const rows = await tx
        .update(coach)
        .set({
          name: data.name,
          phone: data.phone,
          birthDate: data.birthDate ?? null,
        })
        .where(
          and(eq(coach.id, data.id), eq(coach.organizationId, organizationId))
        )
        .returning()
      const updated = rows.at(0)
      if (!updated) return undefined
      if (templateKeys) {
        await tx
          .delete(coachActivity)
          .where(
            and(
              eq(coachActivity.coachId, updated.id),
              inArray(coachActivity.templateKey, teachable),
              notInArray(coachActivity.templateKey, templateKeys)
            )
          )
        await tx
          .insert(coachActivity)
          .values(
            templateKeys.map((templateKey) => ({
              coachId: updated.id,
              templateKey,
              organizationId,
            }))
          )
          .onConflictDoNothing()
      }
      const keys = await templateKeysOf(tx, [updated.id])
      return toRecord(updated, keys.get(updated.id) ?? [])
    })
  } catch (error) {
    return rethrowPhoneTaken(error, organizationId, data.phone)
  }
}

/** Deletes a coach; their classes in every club are kept without a coach. */
export async function deleteCoachRecord(id: string): Promise<void> {
  await db
    .delete(coach)
    .where(and(eq(coach.id, id), eq(coach.organizationId, organizationScope())))
}

/** What deleting the coach leaves without one: classes per club. */
export async function coachClassesByClub(id: string) {
  await requireOrganizationCoach(id)
  return countCoachClassesByClub(id)
}

/** Ensures the coach is the organization's and teaches the activity. */
export async function assertCoachTeaches(
  coachId: string,
  activity: { templateKey: string }
): Promise<void> {
  await requireOrganizationCoach(coachId)
  const rows = await db
    .select({ coachId: coachActivity.coachId })
    .from(coachActivity)
    .where(
      and(
        eq(coachActivity.coachId, coachId),
        eq(coachActivity.templateKey, activity.templateKey)
      )
    )
    .limit(1)
  if (rows.length === 0)
    throw new AppError(
      "errors.coach.wrongActivity",
      "Ese entrenador no enseña esta actividad. Elige otro."
    )
}
