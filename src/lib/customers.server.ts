import { and, asc, count, eq, sql } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import { customerActivityProfile, customer } from "@/db/schema"
import {
  defaultCustomerActivity,
  primaryActivityFor,
  requireActiveActivity,
} from "@/lib/activities.server"
import { activityProvides } from "@/lib/activities/templates"
import { AppError } from "@/lib/errors"
import type { Gender } from "@/lib/customers"

// Data access for the club's customers (no auth). Server-only so the
// Postgres driver stays out of the client bundle. Wrapped by
// customers.functions.ts and reused by reservations and the AI tools.
//
// A customer belongs to an activity when they have a customer_activity_profile
// row for it (padel players, pilates students); one person can be in several.
// The row also holds the activity's level, exposed as `category`. Calls that
// name no activity use the club's default (see defaultCustomerActivity).

export interface CustomerData {
  fullName: string
  email: string
  phone: string
  birthDate?: string | null
  gender: Gender
  // The level, for activities that have levels; ignored otherwise.
  category: string | null
}

export type CustomerRecord = typeof customer.$inferSelect & {
  category: string | null
}

export async function levelsActivityId(
  clubId: string
): Promise<string | undefined> {
  return (await primaryActivityFor(clubId, "levels"))?.id
}

interface Membership {
  activityId: string
  level: string | null
}

// The activity a save puts the customer in, and the level to store there.
// Resolved before writing so a bad activity or missing level saves nothing.
async function resolveMembership(
  clubId: string,
  activityId: string | undefined,
  level: string | null
): Promise<Membership | undefined> {
  const target = activityId
    ? await requireActiveActivity(clubId, activityId)
    : await defaultCustomerActivity(clubId)
  if (!target) return undefined
  const hasLevels = activityProvides(target, "levels")
  if (hasLevels && !level)
    throw new AppError(
      "errors.activity.levelRequired",
      "Elige un nivel para esta actividad."
    )
  return { activityId: target.id, level: hasLevels ? level : null }
}

async function saveMembership(
  clubId: string,
  customerId: string,
  { activityId, level }: Membership
): Promise<void> {
  await db
    .insert(customerActivityProfile)
    .values({ clubId, customerId, activityId, level })
    .onConflictDoUpdate({
      target: [
        customerActivityProfile.customerId,
        customerActivityProfile.activityId,
      ],
      set: { level },
    })
}

/** Puts a customer in an activity, keeping any level they already have. */
export async function joinActivity(
  tx: Tx,
  clubId: string,
  customerId: string,
  activityId: string
): Promise<void> {
  await tx
    .insert(customerActivityProfile)
    .values({ clubId, customerId, activityId })
    .onConflictDoNothing()
}

/**
 * The customers of one activity, with their level in it; or, without an
 * activity, every customer in the club with their level in the levels
 * activity (e.g. to pick a class attendee).
 */
export async function listCustomerRecords(
  clubId: string,
  activityId?: string
): Promise<CustomerRecord[]> {
  if (activityId) {
    const rows = await db
      .select({ row: customer, level: customerActivityProfile.level })
      .from(customer)
      .innerJoin(
        customerActivityProfile,
        and(
          eq(customerActivityProfile.customerId, customer.id),
          eq(customerActivityProfile.activityId, activityId)
        )
      )
      .where(eq(customer.clubId, clubId))
      .orderBy(asc(customer.fullName))
    return rows.map(({ row, level }) => ({ ...row, category: level }))
  }
  const levelsId = (await levelsActivityId(clubId)) ?? null
  const rows = await db
    .select({
      row: customer,
      level: customerActivityProfile.level,
    })
    .from(customer)
    .leftJoin(
      customerActivityProfile,
      and(
        eq(customerActivityProfile.customerId, customer.id),
        sql`${customerActivityProfile.activityId} = ${levelsId}`
      )
    )
    .where(eq(customer.clubId, clubId))
    .orderBy(asc(customer.fullName))
  return rows.map(({ row, level }) => ({ ...row, category: level }))
}

export async function createCustomerRecord(
  clubId: string,
  data: CustomerData,
  activityId?: string
): Promise<CustomerRecord> {
  const { category, ...values } = data
  const membership = await resolveMembership(clubId, activityId, category)
  const [created] = await db
    .insert(customer)
    .values({ ...values, clubId })
    .returning()
  if (membership) await saveMembership(clubId, created.id, membership)
  return { ...created, category: membership?.level ?? null }
}

export async function updateCustomerRecord(
  clubId: string,
  data: { id: string } & CustomerData,
  activityId?: string
): Promise<CustomerRecord | undefined> {
  const { id, category, ...values } = data
  const membership = await resolveMembership(clubId, activityId, category)
  const rows = await db
    .update(customer)
    .set(values)
    .where(and(eq(customer.id, id), eq(customer.clubId, clubId)))
    .returning()
  const updated = rows.at(0)
  if (!updated) return undefined
  if (membership) await saveMembership(clubId, updated.id, membership)
  return { ...updated, category: membership?.level ?? null }
}

export async function deleteCustomerRecord(
  clubId: string,
  id: string
): Promise<{ id: string }> {
  await db
    .delete(customer)
    .where(and(eq(customer.id, id), eq(customer.clubId, clubId)))
  return { id }
}

/**
 * Takes a customer out of one activity's list. Someone left in no activity is
 * deleted, as deleteCustomerRecord does.
 */
export async function removeCustomerFromActivity(
  clubId: string,
  id: string,
  activityId: string
): Promise<{ id: string; deleted: boolean }> {
  return db.transaction(async (tx) => {
    await tx
      .delete(customerActivityProfile)
      .where(
        and(
          eq(customerActivityProfile.customerId, id),
          eq(customerActivityProfile.activityId, activityId),
          eq(customerActivityProfile.clubId, clubId)
        )
      )
    const [{ value }] = await tx
      .select({ value: count() })
      .from(customerActivityProfile)
      .where(eq(customerActivityProfile.customerId, id))
    if (value > 0) return { id, deleted: false }
    await tx
      .delete(customer)
      .where(and(eq(customer.id, id), eq(customer.clubId, clubId)))
    return { id, deleted: true }
  })
}

/**
 * The customer a free-text booking name refers to: an exact match on the full
 * name (ignoring case and surrounding spaces) that identifies exactly one
 * customer in the club. Ambiguous or unknown names return null.
 */
export async function findCustomerIdByName(
  clubId: string,
  name: string
): Promise<string | null> {
  const normalized = name.trim().toLowerCase()
  if (!normalized) return null
  const matches = await db
    .select({ id: customer.id })
    .from(customer)
    .where(
      and(
        eq(customer.clubId, clubId),
        sql`lower(trim(${customer.fullName})) = ${normalized}`
      )
    )
    .limit(2)
  return matches.length === 1 ? matches[0].id : null
}
