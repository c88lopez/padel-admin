import { and, asc, eq, ne } from "drizzle-orm"
import { db } from "@/db"
import { coach, customer, user } from "@/db/schema"
import { organizationScope } from "@/lib/organization-scope.server"
import { isPlayerRole, linksCoach } from "@/lib/users"

// The person a user is a login for: a Player's customer (user.customer_id,
// required) or a Coach's coach (user.coach_id, optional). Each person has at
// most one login. Shared by the server functions and the REST routes, which
// each turn a refusal into their own error model.

export type LinkRefusal = "required" | "notFound" | "taken"

export type PersonLink =
  | { ok: true; id: string | null }
  | { ok: false; reason: LinkRefusal }

// The given person, which must be the organization's and have no other login
// than `userId`'s (the user being edited). Foreign keys ignore row-level
// security, so the person is read in the organization first.
async function checkPerson(
  kind: "customer" | "coach",
  id: string,
  userId: string | undefined
): Promise<PersonLink> {
  const table = kind === "customer" ? customer : coach
  const column = kind === "customer" ? user.customerId : user.coachId
  const found = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, id), eq(table.organizationId, organizationScope())))
    .limit(1)
  if (found.length === 0) return { ok: false, reason: "notFound" }

  const taken = await db
    .select({ id: user.id })
    .from(user)
    .where(userId ? and(eq(column, id), ne(user.id, userId)) : eq(column, id))
    .limit(1)
  if (taken.length > 0) return { ok: false, reason: "taken" }
  return { ok: true, id }
}

/**
 * The customer a user with this role links to: the given one for a Player,
 * which is required; none for any other role.
 */
export async function resolveCustomerLink(
  role: string,
  customerId: string | null | undefined,
  userId?: string
): Promise<PersonLink> {
  if (!isPlayerRole(role)) return { ok: true, id: null }
  if (!customerId) return { ok: false, reason: "required" }
  return checkPerson("customer", customerId, userId)
}

/**
 * The coach a user with this role links to: the given one, if any, for a
 * role that can be a coach's login (COACH_LINK_ROLES); none for the rest.
 */
export async function resolveCoachLink(
  role: string,
  coachId: string | null | undefined,
  userId?: string
): Promise<PersonLink> {
  if (!linksCoach(role) || !coachId) return { ok: true, id: null }
  return checkPerson("coach", coachId, userId)
}

export interface LinkOption {
  id: string
  name: string
  email: string
  // The user already linked to this person, if any.
  userId: string | null
}

/** The organization's customers, with the login each already has. */
export async function listPlayerCustomerOptions(): Promise<LinkOption[]> {
  return db
    .select({
      id: customer.id,
      name: customer.fullName,
      email: customer.email,
      userId: user.id,
    })
    .from(customer)
    .leftJoin(user, eq(user.customerId, customer.id))
    .where(eq(customer.organizationId, organizationScope()))
    .orderBy(asc(customer.fullName))
}

/** The organization's coaches, with the login each already has. */
export async function listCoachUserOptions(): Promise<LinkOption[]> {
  const rows = await db
    .select({ id: coach.id, name: coach.name, userId: user.id })
    .from(coach)
    .leftJoin(user, eq(user.coachId, coach.id))
    .where(eq(coach.organizationId, organizationScope()))
    .orderBy(asc(coach.name))
  // Coaches have no email; the login's is typed in.
  return rows.map((r) => ({ ...r, email: "" }))
}
