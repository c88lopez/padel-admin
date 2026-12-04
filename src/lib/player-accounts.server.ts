import { and, asc, eq, ne } from "drizzle-orm"
import { db } from "@/db"
import { customer, user } from "@/db/schema"
import { organizationScope } from "@/lib/organization-scope.server"
import { isPlayerRole } from "@/lib/users"

// A Player user is a login for one of the organization's customers
// (user.customer_id). Shared by the server functions and the REST routes,
// which each turn a refusal into their own error model.

export type CustomerLinkRefusal =
  | "customerRequired"
  | "customerNotFound"
  | "customerTaken"

export type CustomerLink =
  | { ok: true; customerId: string | null }
  | { ok: false; reason: CustomerLinkRefusal }

/**
 * The customer a user with this role links to: the given one for a Player,
 * which must exist in the organization and have no other login; none for any
 * other role. `userId` is the user being edited, whose own link doesn't count
 * as taken.
 */
export async function resolveCustomerLink(
  role: string,
  customerId: string | null | undefined,
  userId?: string
): Promise<CustomerLink> {
  if (!isPlayerRole(role)) return { ok: true, customerId: null }
  if (!customerId) return { ok: false, reason: "customerRequired" }

  // Foreign keys ignore row-level security, so the customer is read in the
  // organization first.
  const found = await db
    .select({ id: customer.id })
    .from(customer)
    .where(
      and(
        eq(customer.id, customerId),
        eq(customer.organizationId, organizationScope())
      )
    )
    .limit(1)
  if (found.length === 0) return { ok: false, reason: "customerNotFound" }

  const taken = await db
    .select({ id: user.id })
    .from(user)
    .where(
      userId
        ? and(eq(user.customerId, customerId), ne(user.id, userId))
        : eq(user.customerId, customerId)
    )
    .limit(1)
  if (taken.length > 0) return { ok: false, reason: "customerTaken" }
  return { ok: true, customerId }
}

export interface PlayerCustomerOption {
  id: string
  fullName: string
  email: string
  // The user already linked to this customer, if any.
  userId: string | null
}

/** The organization's customers, with the login each already has. */
export async function listPlayerCustomerOptions(): Promise<
  PlayerCustomerOption[]
> {
  return db
    .select({
      id: customer.id,
      fullName: customer.fullName,
      email: customer.email,
      userId: user.id,
    })
    .from(customer)
    .leftJoin(user, eq(user.customerId, customer.id))
    .where(eq(customer.organizationId, organizationScope()))
    .orderBy(asc(customer.fullName))
}
