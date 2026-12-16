import { and, asc, count, eq, ne, sql } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import {
  customerActivityProfile,
  customer,
  user,
  whatsappContact,
} from "@/db/schema"
import type { Customer } from "@/db/schema"
import {
  defaultCustomerActivity,
  primaryActivityFor,
  requireActiveActivity,
} from "@/lib/activities.server"
import { activityProvides } from "@/lib/activities/templates"
import { AppError } from "@/lib/errors"
import { organizationScope } from "@/lib/organization-scope.server"
import { hasPhoneDigits, nameKey, phoneKey } from "@/lib/person-keys"
import type { Gender } from "@/lib/customers"
import type { WhatsappConsent } from "@/lib/communications"

// Data access for the organization's customers (no auth). Customers are shared
// by the organization's clubs; their bookings and class sign-ups stay
// club-scoped. Server-only so the Postgres driver stays out of the client
// bundle. Wrapped by customers.functions.ts and reused by reservations and the
// AI tools.
//
// A customer belongs to an activity when they have a customer_activity_profile
// row for its template (padel players, pilates students), in every club of the
// organization; one person can be in several. The row also holds the level,
// exposed as `category`. Calls that name no activity use the club's default
// (see defaultCustomerActivity).

type Executor = typeof db | Tx

export interface CustomerData {
  fullName: string
  email: string
  phone: string
  birthDate?: string | null
  gender: Gender
  // The level, for activities that have levels; ignored otherwise.
  category: string | null
}

export type CustomerRecord = Omit<Customer, "phoneKey" | "nameKey"> & {
  category: string | null
}

// A listed customer, whether they have a Player login (user.customer_id), so
// pickers can tell them apart, and their phone's WhatsApp consent.
export type CustomerListRecord = CustomerRecord & {
  hasAccount: boolean
  whatsappConsent: WhatsappConsent
}

const IDENTITY_UNIQUE = "customer_organization_id_phone_key_name_key_unique"

const customerColumns = {
  id: customer.id,
  organizationId: customer.organizationId,
  fullName: customer.fullName,
  email: customer.email,
  phone: customer.phone,
  birthDate: customer.birthDate,
  gender: customer.gender,
  createdAt: customer.createdAt,
}

/** The template whose levels the club shows outside an activity's list. */
export async function levelsTemplateKey(
  clubId: string
): Promise<string | undefined> {
  return (await primaryActivityFor(clubId, "levels"))?.templateKey
}

interface Membership {
  templateKey: string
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
  return { templateKey: target.templateKey, level: hasLevels ? level : null }
}

async function saveMembership(
  executor: Executor,
  customerId: string,
  { templateKey, level }: Membership
): Promise<void> {
  await executor
    .insert(customerActivityProfile)
    .values({
      customerId,
      templateKey,
      level,
      organizationId: organizationScope(),
    })
    .onConflictDoUpdate({
      target: [
        customerActivityProfile.customerId,
        customerActivityProfile.templateKey,
      ],
      set: { level },
    })
}

async function hasMembership(
  customerId: string,
  templateKey: string
): Promise<boolean> {
  const rows = await db
    .select({ id: customerActivityProfile.id })
    .from(customerActivityProfile)
    .where(
      and(
        eq(customerActivityProfile.customerId, customerId),
        eq(customerActivityProfile.templateKey, templateKey)
      )
    )
    .limit(1)
  return rows.length > 0
}

/** Puts a customer in an activity, keeping any level they already have. */
export async function joinActivity(
  tx: Tx,
  customerId: string,
  templateKey: string
): Promise<void> {
  await tx
    .insert(customerActivityProfile)
    .values({
      customerId,
      templateKey,
      organizationId: organizationScope(),
    })
    .onConflictDoNothing()
}

// Refuses a phone without digits, or the name and phone of another customer
// of the organization. A shared phone with a different name (a family) is
// fine. When that customer isn't in the activity yet the error says so
// (existsOutsideActivity), so the form can offer to add them instead.
async function assertIdentityFree(
  data: { fullName: string; phone: string },
  membership: Membership | undefined,
  exceptId?: string
): Promise<void> {
  if (!hasPhoneDigits(data.phone))
    throw new AppError(
      "errors.customer.phoneInvalid",
      "El teléfono tiene que tener números."
    )
  const rows = await db
    .select({ id: customer.id })
    .from(customer)
    .where(
      and(
        eq(customer.organizationId, organizationScope()),
        eq(customer.phoneKey, phoneKey(data.phone)),
        eq(customer.nameKey, nameKey(data.fullName)),
        exceptId ? ne(customer.id, exceptId) : undefined
      )
    )
    .limit(1)
  const taken = rows.at(0)
  if (!taken) return
  if (membership && !(await hasMembership(taken.id, membership.templateKey)))
    throw new AppError(
      "errors.customer.existsOutsideActivity",
      "Ya existe un cliente con ese nombre y teléfono, pero no está en esta actividad.",
      { customerId: taken.id }
    )
  throw new AppError(
    "errors.customer.exists",
    "Ya existe un cliente con ese nombre y teléfono.",
    { customerId: taken.id }
  )
}

// A save that lost a race to the unique index gets the same error.
async function rethrowIdentityTaken(
  error: unknown,
  data: { fullName: string; phone: string },
  membership: Membership | undefined,
  exceptId?: string
): Promise<never> {
  const cause = (error as { cause?: { constraint?: string } }).cause
  if (cause?.constraint === IDENTITY_UNIQUE)
    await assertIdentityFree(data, membership, exceptId)
  throw error
}

/**
 * The organization's customer, read in the request's scope: foreign keys
 * ignore row-level security, so every write that takes a customer id checks it
 * here first.
 */
export async function requireOrganizationCustomer(
  customerId: string,
  executor: Executor = db
): Promise<CustomerRecord> {
  const rows = await executor
    .select(customerColumns)
    .from(customer)
    .where(
      and(
        eq(customer.id, customerId),
        eq(customer.organizationId, organizationScope())
      )
    )
    .limit(1)
  const row = rows.at(0)
  if (!row)
    throw new AppError("errors.customer.notFound", "Ese cliente ya no existe.")
  return { ...row, category: null }
}

/**
 * The organization's customers of one activity (by template), with their
 * level in it; or, without one, every customer of the organization with their
 * level in the club's levels activity (e.g. to pick a class attendee).
 */
export async function listCustomerRecords(
  clubId: string,
  templateKey?: string
): Promise<CustomerListRecord[]> {
  const organizationId = organizationScope()
  const columns = {
    row: customerColumns,
    level: customerActivityProfile.level,
    accountId: user.id,
    consent: whatsappContact.consent,
  }
  const toRecord = ({
    row,
    level,
    accountId,
    consent,
  }: {
    row: Omit<CustomerRecord, "category">
    level: string | null
    accountId: string | null
    consent: WhatsappConsent | null
  }) => ({
    ...row,
    category: level,
    hasAccount: accountId !== null,
    whatsappConsent: consent ?? "unknown",
  })
  // Consent belongs to the phone, shared by everyone with its digits.
  const consentOn = and(
    eq(whatsappContact.organizationId, customer.organizationId),
    eq(whatsappContact.phoneKey, customer.phoneKey)
  )
  if (templateKey) {
    const rows = await db
      .select(columns)
      .from(customer)
      .innerJoin(
        customerActivityProfile,
        and(
          eq(customerActivityProfile.customerId, customer.id),
          eq(customerActivityProfile.templateKey, templateKey)
        )
      )
      .leftJoin(user, eq(user.customerId, customer.id))
      .leftJoin(whatsappContact, consentOn)
      .where(eq(customer.organizationId, organizationId))
      .orderBy(asc(customer.fullName))
    return rows.map(toRecord)
  }
  const levelsKey = (await levelsTemplateKey(clubId)) ?? null
  const rows = await db
    .select(columns)
    .from(customer)
    .leftJoin(
      customerActivityProfile,
      and(
        eq(customerActivityProfile.customerId, customer.id),
        sql`${customerActivityProfile.templateKey} = ${levelsKey}`
      )
    )
    .leftJoin(user, eq(user.customerId, customer.id))
    .leftJoin(whatsappContact, consentOn)
    .where(eq(customer.organizationId, organizationId))
    .orderBy(asc(customer.fullName))
  return rows.map(toRecord)
}

export async function createCustomerRecord(
  clubId: string,
  data: CustomerData,
  activityId?: string
): Promise<CustomerRecord> {
  const { category, ...values } = data
  const membership = await resolveMembership(clubId, activityId, category)
  await assertIdentityFree(values, membership)
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(customer)
        .values({ ...values, organizationId: organizationScope() })
        .returning(customerColumns)
      if (membership) await saveMembership(tx, created.id, membership)
      return { ...created, category: membership?.level ?? null }
    })
  } catch (error) {
    return rethrowIdentityTaken(error, values, membership)
  }
}

/**
 * Changes a customer's own contact details (a Player editing their profile),
 * keeping their name: the phone can't make them someone else's duplicate.
 */
export async function updateCustomerContact(
  id: string,
  data: { email: string; phone: string; birthDate: string | null }
): Promise<CustomerRecord> {
  const current = await requireOrganizationCustomer(id)
  const identity = { fullName: current.fullName, phone: data.phone }
  await assertIdentityFree(identity, undefined, id)
  try {
    const [updated] = await db
      .update(customer)
      .set(data)
      .where(
        and(
          eq(customer.id, id),
          eq(customer.organizationId, organizationScope())
        )
      )
      .returning(customerColumns)
    return { ...updated, category: null }
  } catch (error) {
    return rethrowIdentityTaken(error, identity, undefined, id)
  }
}

/** Edits a customer for every club of the organization. */
export async function updateCustomerRecord(
  clubId: string,
  data: { id: string } & CustomerData,
  activityId?: string
): Promise<CustomerRecord | undefined> {
  const { id, category, ...values } = data
  const membership = await resolveMembership(clubId, activityId, category)
  // Renaming onto someone else is refused outright, never "add them instead".
  await assertIdentityFree(values, undefined, id)
  try {
    return await db.transaction(async (tx) => {
      const rows = await tx
        .update(customer)
        .set(values)
        .where(
          and(
            eq(customer.id, id),
            eq(customer.organizationId, organizationScope())
          )
        )
        .returning(customerColumns)
      const updated = rows.at(0)
      if (!updated) return undefined
      if (membership) await saveMembership(tx, updated.id, membership)
      return { ...updated, category: membership?.level ?? null }
    })
  } catch (error) {
    return rethrowIdentityTaken(error, values, undefined, id)
  }
}

/**
 * Adds an existing customer to an activity (the form's way out when the
 * person it was creating already exists), with the level chosen there.
 */
export async function addCustomerToActivity(
  clubId: string,
  id: string,
  activityId: string | undefined,
  level: string | null
): Promise<CustomerRecord> {
  const membership = await resolveMembership(clubId, activityId, level)
  const found = await requireOrganizationCustomer(id)
  if (membership) await saveMembership(db, id, membership)
  return { ...found, category: membership?.level ?? null }
}

/** Deletes a customer from the organization, with their sign-ups everywhere. */
export async function deleteCustomerRecord(
  id: string
): Promise<{ id: string }> {
  await db
    .delete(customer)
    .where(
      and(eq(customer.id, id), eq(customer.organizationId, organizationScope()))
    )
  return { id }
}

/**
 * Takes a customer out of one activity's list, in every club. Someone left in
 * no activity is deleted, as deleteCustomerRecord does.
 */
export async function removeCustomerFromActivity(
  id: string,
  templateKey: string
): Promise<{ id: string; deleted: boolean }> {
  const organizationId = organizationScope()
  return db.transaction(async (tx) => {
    await tx
      .delete(customerActivityProfile)
      .where(
        and(
          eq(customerActivityProfile.customerId, id),
          eq(customerActivityProfile.templateKey, templateKey),
          eq(customerActivityProfile.organizationId, organizationId)
        )
      )
    const [{ value }] = await tx
      .select({ value: count() })
      .from(customerActivityProfile)
      .where(eq(customerActivityProfile.customerId, id))
    if (value > 0) return { id, deleted: false }
    await tx
      .delete(customer)
      .where(
        and(eq(customer.id, id), eq(customer.organizationId, organizationId))
      )
    return { id, deleted: true }
  })
}

/**
 * The customer a free-text booking name refers to: the normalized name
 * (nameKey) of exactly one customer in the organization. Ambiguous or unknown
 * names return null.
 */
export async function findCustomerIdByName(
  name: string
): Promise<string | null> {
  const key = nameKey(name)
  if (!key) return null
  const matches = await db
    .select({ id: customer.id })
    .from(customer)
    .where(
      and(
        eq(customer.organizationId, organizationScope()),
        eq(customer.nameKey, key)
      )
    )
    .limit(2)
  return matches.length === 1 ? matches[0].id : null
}
