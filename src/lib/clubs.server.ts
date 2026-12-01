import { and, asc, eq, ne, notExists, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { z } from "zod"
import { TENANT_STATUSES } from "@/lib/organizations"
import { db } from "@/db"
import { withClubScope } from "@/db/tenant"
import { club, clubMember } from "@/db/schema"
import { seedDefaultSpaces } from "@/lib/spaces.server"
import { ensureDefaultActivities } from "@/lib/activities.server"
import { seedDefaultReservationSettings } from "@/lib/reservation-settings.server"

// Pure data-access helpers for clubs (no auth). Kept in a server-only module so
// the Postgres driver (`pg`) never leaks into the client bundle. Club
// provisioning is only reachable through the hidden platform API
// (src/routes/api/platform/organizations/$organizationId/clubs,
// PLATFORM_API_KEY), in the organization it names: these run in the
// current scope, so they only see that organization's clubs.

// Slug reserved for the Default Club created by migration 0004. It must always
// exist (it owns the originally-migrated data), so it cannot be deleted.
export const DEFAULT_CLUB_SLUG = "default"

// Request bodies for the platform API's club endpoints. POST takes a full club,
// PATCH any subset of its fields.
export const clubInput = z.object({
  name: z.string().trim().min(1),
  status: z.enum(TENANT_STATUSES).default("active"),
})

export const clubPatchInput = z
  .object({
    name: z.string().trim().min(1),
    status: z.enum(TENANT_STATUSES),
  })
  .partial()

export interface ClubRecord {
  id: string
  name: string
  slug: string
  status: string
  memberCount: number
  createdAt: Date
}

export interface ClubInput {
  name: string
  status: "active" | "inactive"
}

export interface ClubPatch {
  name?: string
  status?: "active" | "inactive"
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

// Returns a unique slug derived from `name`, appending -2, -3, … on collision.
async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name) || "club"
  const existing = await db
    .select({ slug: club.slug })
    .from(club)
    .where(sql`${club.slug} = ${base} OR ${club.slug} LIKE ${base + "-%"}`)
  const taken = new Set(existing.map((r) => r.slug))
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

export async function listClubRecords(): Promise<ClubRecord[]> {
  return db
    .select({
      id: club.id,
      name: club.name,
      slug: club.slug,
      status: club.status,
      memberCount: sql<number>`count(${clubMember.userId})::int`,
      createdAt: club.createdAt,
    })
    .from(club)
    .leftJoin(clubMember, eq(clubMember.clubId, club.id))
    .groupBy(club.id)
    .orderBy(asc(club.name))
}

export async function getClubRecord(id: string): Promise<ClubRecord | null> {
  const rows = await db
    .select({
      id: club.id,
      name: club.name,
      slug: club.slug,
      status: club.status,
      memberCount: sql<number>`count(${clubMember.userId})::int`,
      createdAt: club.createdAt,
    })
    .from(club)
    .leftJoin(clubMember, eq(clubMember.clubId, club.id))
    .where(eq(club.id, id))
    .groupBy(club.id)
  return rows.length > 0 ? rows[0] : null
}

export async function createClubRecord(data: ClubInput): Promise<ClubRecord> {
  const slug = await uniqueSlug(data.name)
  const [created] = await db
    .insert(club)
    .values({ name: data.name, slug, status: data.status })
    .returning({ id: club.id })
  // Give every new club its default activity, bookable courts and reservation
  // rules, as that club, since row-level security only shows a club its rows.
  await withClubScope(created.id, async () => {
    await ensureDefaultActivities(created.id)
    await seedDefaultSpaces(created.id)
    await seedDefaultReservationSettings(created.id)
  })
  const record = await getClubRecord(created.id)
  if (!record) throw new Error("Club not found.")
  return record
}

export async function updateClubRecord(
  data: { id: string } & ClubPatch
): Promise<ClubRecord> {
  const set: ClubPatch = {}
  if (data.name !== undefined) set.name = data.name
  if (data.status !== undefined) set.status = data.status

  // Nothing to change — just return the current record (or 404 if it's gone).
  if (Object.keys(set).length === 0) {
    const existing = await getClubRecord(data.id)
    if (!existing) throw new Error("Club not found.")
    return existing
  }

  const updated = await db
    .update(club)
    .set(set)
    .where(eq(club.id, data.id))
    .returning({ id: club.id })
  if (updated.length === 0) throw new Error("Club not found.")
  const record = await getClubRecord(updated[0].id)
  if (!record) throw new Error("Club not found.")
  return record
}

export async function deleteClubRecord(id: string): Promise<{ id: string }> {
  const rows = await db
    .select({ slug: club.slug })
    .from(club)
    .where(eq(club.id, id))
    .limit(1)
  if (rows.length === 0) throw new Error("Club not found.")
  if (rows[0].slug === DEFAULT_CLUB_SLUG) {
    throw new Error("The Default Club cannot be deleted.")
  }
  // FK cascades remove all of the club's data and memberships. Every user needs
  // a club, so the delete is refused while a member belongs to no other one:
  // move them to another club or delete them first.
  await db.transaction(async (tx) => {
    const other = alias(clubMember, "other")
    const stranded = await tx
      .select({ userId: clubMember.userId })
      .from(clubMember)
      .where(
        and(
          eq(clubMember.clubId, id),
          notExists(
            tx
              .select({ one: sql`1` })
              .from(other)
              .where(
                and(eq(other.userId, clubMember.userId), ne(other.clubId, id))
              )
          )
        )
      )
    if (stranded.length > 0) {
      throw new Error(
        `The club cannot be deleted while ${stranded.length} member(s) belong to no other club.`
      )
    }
    await tx.delete(club).where(eq(club.id, id))
  })
  return { id }
}
