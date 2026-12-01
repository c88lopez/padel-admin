import { asc, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { withOrganizationScope } from "@/db/tenant"
import { organization } from "@/db/schema"
import { ORGANIZATION_SLUG, TENANT_STATUSES } from "@/lib/organizations"
import { createUserRecord } from "@/lib/users.server"
import type { UserRecord } from "@/lib/users.server"

// Data access for organizations. The organization table has no row-level
// security, so these work before a request has a scope. Organizations are
// provisioned only through the hidden platform API
// (src/routes/api/platform/organizations, PLATFORM_API_KEY).

export interface ActiveOrganization {
  id: string
  name: string
}

/** The active organization with this slug, or null. */
export async function findActiveOrganizationBySlug(
  slug: string
): Promise<ActiveOrganization | null> {
  const rows = await db
    .select({
      id: organization.id,
      name: organization.name,
      status: organization.status,
    })
    .from(organization)
    .where(eq(organization.slug, slug))
    .limit(1)
  const found = rows.at(0)
  return found?.status === "active" ? { id: found.id, name: found.name } : null
}

const slugInput = z
  .string()
  .trim()
  .regex(ORGANIZATION_SLUG, "A lowercase DNS label (a-z, 0-9 and -).")

// Request bodies for the platform API. POST creates the organization with its
// first Owner, its only way in: its users can't be created any other way.
export const organizationInput = z.object({
  slug: slugInput,
  name: z.string().trim().min(1),
  owner: z.object({
    name: z.string().trim().min(1),
    email: z.string().trim().email(),
    password: z.string().min(8),
  }),
})

export const organizationPatchInput = z
  .object({
    slug: slugInput,
    name: z.string().trim().min(1),
    status: z.enum(TENANT_STATUSES),
  })
  .partial()

export type OrganizationInput = z.infer<typeof organizationInput>
export type OrganizationPatch = z.infer<typeof organizationPatchInput>

export interface OrganizationRecord {
  id: string
  slug: string
  name: string
  status: string
  createdAt: Date
}

const recordColumns = {
  id: organization.id,
  slug: organization.slug,
  name: organization.name,
  status: organization.status,
  createdAt: organization.createdAt,
}

export async function listOrganizationRecords(): Promise<OrganizationRecord[]> {
  return db
    .select(recordColumns)
    .from(organization)
    .orderBy(asc(organization.slug))
}

export async function getOrganizationRecord(
  id: string
): Promise<OrganizationRecord | null> {
  const rows = await db
    .select(recordColumns)
    .from(organization)
    .where(eq(organization.id, id))
    .limit(1)
  return rows.at(0) ?? null
}

async function assertSlugFree(slug: string, exceptId?: string) {
  const rows = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.slug, slug))
    .limit(1)
  const taken = rows.at(0)
  if (taken && taken.id !== exceptId) {
    throw new Error("An organization with this slug already exists.")
  }
}

/**
 * Creates an organization and its first Owner. With no clubs yet, the Owner
 * reaches none until the first club is created (POST …/clubs).
 */
export async function createOrganizationRecord(
  data: OrganizationInput
): Promise<{ organization: OrganizationRecord; owner: UserRecord }> {
  await assertSlugFree(data.slug)
  const [created] = await db
    .insert(organization)
    .values({ slug: data.slug, name: data.name })
    .returning(recordColumns)
  try {
    const owner = await withOrganizationScope(created.id, () =>
      createUserRecord({ ...data.owner, role: "Owner" })
    )
    return { organization: created, owner }
  } catch (error) {
    // No organization without a way in.
    await db.delete(organization).where(eq(organization.id, created.id))
    throw error
  }
}

export async function updateOrganizationRecord(
  id: string,
  patch: OrganizationPatch
): Promise<OrganizationRecord> {
  if (patch.slug !== undefined) await assertSlugFree(patch.slug, id)
  if (Object.keys(patch).length === 0) {
    const existing = await getOrganizationRecord(id)
    if (!existing) throw new Error("Organization not found.")
    return existing
  }
  const rows = await db
    .update(organization)
    .set(patch)
    .where(eq(organization.id, id))
    .returning(recordColumns)
  const updated = rows.at(0)
  if (!updated) throw new Error("Organization not found.")
  return updated
}

/**
 * Runs `fn` in the named organization's scope (the platform API names its
 * organization in the path). Throws "not found" for an unknown id.
 */
export async function inOrganization<T>(
  id: string,
  fn: (organization: OrganizationRecord) => PromiseLike<T>
): Promise<T> {
  const found = await getOrganizationRecord(id)
  if (!found) throw new Error("Organization not found.")
  return withOrganizationScope(found.id, () => fn(found))
}
