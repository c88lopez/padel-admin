import { and, asc, count, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { customer, customerGroup, customerGroupMember } from "@/db/schema"
import { AppError } from "@/lib/errors"
import { organizationScope } from "@/lib/organization-scope.server"

// Data access for the organization's customer groups (no auth). Wrapped by
// customer-groups.functions.ts. Foreign keys ignore row-level security, so
// every write that takes a group or customer id reads it in the organization
// first.

export interface CustomerGroupRecord {
  id: string
  name: string
  description: string
  memberCount: number
  // The first MEMBER_PREVIEW members' names, alphabetically, for the list's
  // tooltip.
  memberNames: string[]
}

export const MEMBER_PREVIEW = 20

export interface CustomerGroupInput {
  name: string
  description: string
}

export interface CustomerGroupMemberRecord {
  id: string
  fullName: string
  phone: string
}

const NAME_UNIQUE = "customer_group_organization_id_name_unique"

async function withNameCheck<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    const cause = (error as { cause?: { constraint?: string } }).cause
    if (cause?.constraint === NAME_UNIQUE)
      throw new AppError(
        "errors.customerGroup.nameTaken",
        "Ya existe un grupo con ese nombre."
      )
    throw error
  }
}

const inGroup = (id: string) =>
  and(
    eq(customerGroup.id, id),
    eq(customerGroup.organizationId, organizationScope())
  )

async function requireOrganizationGroup(id: string): Promise<void> {
  const rows = await db
    .select({ id: customerGroup.id })
    .from(customerGroup)
    .where(inGroup(id))
    .limit(1)
  if (rows.length === 0)
    throw new AppError(
      "errors.customerGroup.notFound",
      "Ese grupo ya no existe."
    )
}

export async function listCustomerGroupRecords(): Promise<
  CustomerGroupRecord[]
> {
  const rows = await db
    .select({
      id: customerGroup.id,
      name: customerGroup.name,
      description: customerGroup.description,
      memberCount: count(customerGroupMember.id),
      memberNames: sql<
        string[]
      >`coalesce((array_agg(${customer.fullName} ORDER BY ${customer.fullName}) FILTER (WHERE ${customer.id} IS NOT NULL))[1:${sql.raw(String(MEMBER_PREVIEW))}], '{}')`,
    })
    .from(customerGroup)
    .leftJoin(
      customerGroupMember,
      eq(customerGroupMember.groupId, customerGroup.id)
    )
    .leftJoin(customer, eq(customer.id, customerGroupMember.customerId))
    .where(eq(customerGroup.organizationId, organizationScope()))
    .groupBy(customerGroup.id)
    .orderBy(asc(customerGroup.name))
  return rows
}

export async function createCustomerGroupRecord(
  input: CustomerGroupInput
): Promise<{ id: string }> {
  return withNameCheck(async () => {
    const [created] = await db
      .insert(customerGroup)
      .values({ ...input, organizationId: organizationScope() })
      .returning({ id: customerGroup.id })
    return created
  })
}

export async function updateCustomerGroupRecord(
  id: string,
  input: CustomerGroupInput
): Promise<void> {
  await requireOrganizationGroup(id)
  await withNameCheck(() =>
    db
      .update(customerGroup)
      .set({ ...input, updatedAt: new Date() })
      .where(inGroup(id))
  )
}

export async function deleteCustomerGroupRecord(id: string): Promise<void> {
  await requireOrganizationGroup(id)
  await db.delete(customerGroup).where(inGroup(id))
}

export async function listCustomerGroupMemberRecords(
  groupId: string
): Promise<CustomerGroupMemberRecord[]> {
  await requireOrganizationGroup(groupId)
  return db
    .select({
      id: customer.id,
      fullName: customer.fullName,
      phone: customer.phone,
    })
    .from(customerGroupMember)
    .innerJoin(customer, eq(customer.id, customerGroupMember.customerId))
    .where(
      and(
        eq(customerGroupMember.groupId, groupId),
        eq(customerGroupMember.organizationId, organizationScope())
      )
    )
    .orderBy(asc(customer.fullName))
}

/** Adds customers to a group, skipping those already in it. */
export async function addCustomerGroupMembers(
  groupId: string,
  customerIds: readonly string[]
): Promise<{ added: number }> {
  await requireOrganizationGroup(groupId)
  const ids = [...new Set(customerIds)]
  const organizationId = organizationScope()
  const found = await db
    .select({ id: customer.id })
    .from(customer)
    .where(
      and(
        inArray(customer.id, ids),
        eq(customer.organizationId, organizationId)
      )
    )
  if (found.length !== ids.length)
    throw new AppError(
      "errors.customer.notFound",
      "Alguno de esos clientes ya no existe."
    )
  const added = await db
    .insert(customerGroupMember)
    .values(ids.map((customerId) => ({ groupId, customerId, organizationId })))
    .onConflictDoNothing()
    .returning({ id: customerGroupMember.id })
  return { added: added.length }
}

export async function removeCustomerGroupMember(
  groupId: string,
  customerId: string
): Promise<void> {
  await requireOrganizationGroup(groupId)
  await db
    .delete(customerGroupMember)
    .where(
      and(
        eq(customerGroupMember.groupId, groupId),
        eq(customerGroupMember.customerId, customerId),
        eq(customerGroupMember.organizationId, organizationScope())
      )
    )
}
