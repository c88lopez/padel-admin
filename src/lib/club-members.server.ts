import { and, asc, eq, inArray, notInArray } from "drizzle-orm"
import { db } from "@/db"
import { club, clubMember } from "@/db/schema"
import { reachesEveryClub } from "@/lib/permissions"

// Data access for the clubs a user reaches. Owners and Admins reach every
// active club of their organization; the other roles reach the clubs they're
// assigned to (club_member rows). Both are ordered lists whose first club is
// the user's default. Queries run in the request's organization, so they never
// see another's clubs.

const membershipOrder = [asc(clubMember.createdAt), asc(clubMember.clubId)]

export interface MemberClub {
  id: string
  name: string
}

export interface AccessibleClub extends MemberClub {
  accent: string
}

/**
 * The clubs a user can act in, default club first: every active club of the
 * organization for Owner and Admin (oldest first), otherwise their assigned
 * clubs in membership order.
 */
export async function listAccessibleClubs(user: {
  id: string
  role?: string | null
}): Promise<AccessibleClub[]> {
  const columns = { id: club.id, name: club.name, accent: club.accent }
  if (reachesEveryClub(user.role)) {
    return db
      .select(columns)
      .from(club)
      .where(eq(club.status, "active"))
      .orderBy(asc(club.createdAt), asc(club.id))
  }
  return db
    .select(columns)
    .from(clubMember)
    .innerJoin(club, eq(club.id, clubMember.clubId))
    .where(eq(clubMember.userId, user.id))
    .orderBy(...membershipOrder)
}

export async function listAccessibleClubIds(user: {
  id: string
  role?: string | null
}): Promise<string[]> {
  return (await listAccessibleClubs(user)).map((c) => c.id)
}

/** The user's club ids, default club first. */
export async function listMemberClubIds(userId: string): Promise<string[]> {
  const rows = await db
    .select({ clubId: clubMember.clubId })
    .from(clubMember)
    .where(eq(clubMember.userId, userId))
    .orderBy(...membershipOrder)
  return rows.map((r) => r.clubId)
}

/** Each user's clubs, default club first. Users without clubs are left out. */
export async function listMemberClubs(
  userIds: string[]
): Promise<Map<string, MemberClub[]>> {
  const byUser = new Map<string, MemberClub[]>()
  if (userIds.length === 0) return byUser
  const rows = await db
    .select({ userId: clubMember.userId, id: club.id, name: club.name })
    .from(clubMember)
    .innerJoin(club, eq(club.id, clubMember.clubId))
    .where(inArray(clubMember.userId, userIds))
    .orderBy(...membershipOrder)
  for (const { userId, id, name } of rows) {
    const list = byUser.get(userId) ?? []
    list.push({ id, name })
    byUser.set(userId, list)
  }
  return byUser
}

/**
 * Makes `clubIds` the user's clubs. Clubs the user already belongs to keep
 * their place; new ones go after them in the given order, so on a user with no
 * clubs `clubIds[0]` becomes the default club.
 */
export async function setMemberships(
  userId: string,
  clubIds: string[]
): Promise<void> {
  const wanted = [...new Set(clubIds)]
  await db
    .delete(clubMember)
    .where(
      wanted.length > 0
        ? and(
            eq(clubMember.userId, userId),
            notInArray(clubMember.clubId, wanted)
          )
        : eq(clubMember.userId, userId)
    )
  if (wanted.length === 0) return
  const kept = new Set(await listMemberClubIds(userId))
  const added = wanted.filter((id) => !kept.has(id))
  // Spaced a millisecond apart so the order they were given in is the order
  // they sort in.
  const now = Date.now()
  if (added.length > 0) {
    await db.insert(clubMember).values(
      added.map((clubId, i) => ({
        userId,
        clubId,
        createdAt: new Date(now + i),
      }))
    )
  }
}
