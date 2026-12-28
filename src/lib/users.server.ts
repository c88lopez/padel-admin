import { asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { account, club, user } from "@/db/schema"
import { auth } from "@/lib/auth"
import { ApiError } from "@/lib/api-error"
import {
  listMemberClubIds,
  listMemberClubs,
  setMemberships,
} from "@/lib/club-members.server"
import type { MemberClub } from "@/lib/club-members.server"
import { assignsClubs } from "@/lib/permissions"
import { resolveCoachLink, resolveCustomerLink } from "@/lib/user-links.server"
import type { LinkRefusal, PersonLink } from "@/lib/user-links.server"
import type { UserRole } from "@/lib/users"

// Pure data-access helpers for users (no auth). Kept in a server-only module so
// the Postgres driver (`pg`) never leaks into the client bundle. Used by the
// REST routes under src/routes/api/users (API-key/session via
// requireApiAccess). They run in the request's organization, so they only see
// its users and clubs; the route layer is responsible for authz.

export interface UserRecord {
  id: string
  name: string
  email: string
  role: string
  status: string
  // A Player's customer.
  customerId: string | null
  // A Coach's coach, if linked.
  coachId: string | null
  // The clubs the user is assigned to, default club first. Empty for Owner
  // and Admin, who reach every club of the organization, and for Players.
  clubs: MemberClub[]
  createdAt: Date
}

export interface UserInput {
  name: string
  email: string
  role: UserRole
  password: string
  clubIds?: string[]
  customerId?: string | null
  coachId?: string | null
}

export interface UserPatch {
  name?: string
  email?: string
  role?: UserRole
  clubIds?: string[]
  customerId?: string | null
  coachId?: string | null
}

// The clubs a user is assigned to: none for Owner and Admin, who reach every
// club, or for Players, otherwise at least one existing club. Without `clubIds`, the user
// keeps `current`.
async function resolveClubIds(
  role: string,
  clubIds: string[] | undefined,
  current: string[]
): Promise<string[]> {
  if (!assignsClubs(role)) return []
  const ids = clubIds !== undefined ? [...new Set(clubIds)] : current
  if (ids.length === 0) {
    throw new Error("A user needs at least one club.")
  }

  const found = await db
    .select({ id: club.id })
    .from(club)
    .where(inArray(club.id, ids))
  if (found.length !== ids.length) {
    throw new Error("One or more clubs were not found.")
  }
  return ids
}

const CUSTOMER_LINK_ERRORS: Record<LinkRefusal, [number, string]> = {
  required: [400, "A Player needs a customerId."],
  notFound: [404, "Customer not found."],
  taken: [409, "A user for this customer already exists."],
}

const COACH_LINK_ERRORS: Record<LinkRefusal, [number, string]> = {
  required: [400, "A coachId is required."],
  notFound: [404, "Coach not found."],
  taken: [409, "A user for this coach already exists."],
}

function linkedId(
  link: PersonLink,
  errors: Record<LinkRefusal, [number, string]>
): string | null {
  if (!link.ok) throw new ApiError(...errors[link.reason])
  return link.id
}

// The people a user of this role is a login for: a Player's customer, a
// Coach's coach, or neither.
async function personLinks(
  role: string,
  data: { customerId?: string | null; coachId?: string | null },
  userId?: string
): Promise<{ customerId: string | null; coachId: string | null }> {
  return {
    customerId: linkedId(
      await resolveCustomerLink(role, data.customerId, userId),
      CUSTOMER_LINK_ERRORS
    ),
    coachId: linkedId(
      await resolveCoachLink(role, data.coachId, userId),
      COACH_LINK_ERRORS
    ),
  }
}

async function hashPassword(password: string): Promise<string> {
  const ctx = await auth.$context
  return ctx.password.hash(password)
}

const baseSelect = {
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  status: user.status,
  customerId: user.customerId,
  coachId: user.coachId,
  createdAt: user.createdAt,
}

async function withClubs(
  rows: Omit<UserRecord, "clubs">[]
): Promise<UserRecord[]> {
  const clubs = await listMemberClubs(rows.map((r) => r.id))
  return rows.map((r) => ({ ...r, clubs: clubs.get(r.id) ?? [] }))
}

export async function listUserRecords(): Promise<UserRecord[]> {
  return withClubs(
    await db.select(baseSelect).from(user).orderBy(asc(user.createdAt))
  )
}

export async function getUserRecord(id: string): Promise<UserRecord | null> {
  const rows = await db
    .select(baseSelect)
    .from(user)
    .where(eq(user.id, id))
    .limit(1)
  if (rows.length === 0) return null
  const [record] = await withClubs(rows)
  return record
}

export async function createUserRecord(data: UserInput): Promise<UserRecord> {
  const clubIds = await resolveClubIds(data.role, data.clubIds, [])
  const links = await personLinks(data.role, data)

  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, data.email))
    .limit(1)
  if (existing.length > 0) {
    throw new Error("A user with this email already exists.")
  }

  const id = crypto.randomUUID()
  const now = new Date()
  await db.insert(user).values({
    id,
    name: data.name,
    email: data.email,
    role: data.role,
    ...links,
    status: "active",
    emailVerified: false,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(account).values({
    id: crypto.randomUUID(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: await hashPassword(data.password),
    createdAt: now,
    updatedAt: now,
  })
  await setMemberships(id, clubIds)

  const record = await getUserRecord(id)
  if (!record) throw new Error("User not found.")
  return record
}

export async function updateUserRecord(
  data: { id: string } & UserPatch
): Promise<UserRecord> {
  const current = await db
    .select({
      id: user.id,
      role: user.role,
      customerId: user.customerId,
      coachId: user.coachId,
    })
    .from(user)
    .where(eq(user.id, data.id))
    .limit(1)
  if (current.length === 0) throw new Error("User not found.")
  const role = data.role ?? current[0].role
  const links = await personLinks(
    role,
    {
      customerId:
        data.customerId === undefined ? current[0].customerId : data.customerId,
      coachId: data.coachId === undefined ? current[0].coachId : data.coachId,
    },
    data.id
  )

  if (data.email !== undefined) {
    const clash = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, data.email))
      .limit(1)
    if (clash.length > 0 && clash[0].id !== data.id) {
      throw new Error("A user with this email already exists.")
    }
  }

  const set: Record<string, unknown> = { updatedAt: new Date() }
  if (data.name !== undefined) set.name = data.name
  if (data.email !== undefined) set.email = data.email
  if (data.role !== undefined) set.role = data.role
  set.customerId = links.customerId
  set.coachId = links.coachId

  // Recompute the user's clubs only when they or the role change.
  if (data.clubIds !== undefined || data.role !== undefined) {
    const clubIds = await resolveClubIds(
      role,
      data.clubIds,
      await listMemberClubIds(data.id)
    )
    await db.update(user).set(set).where(eq(user.id, data.id))
    await setMemberships(data.id, clubIds)
  } else {
    await db.update(user).set(set).where(eq(user.id, data.id))
  }

  const record = await getUserRecord(data.id)
  if (!record) throw new Error("User not found.")
  return record
}

export async function deleteUserRecord(id: string): Promise<{ id: string }> {
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, id))
    .limit(1)
  if (rows.length === 0) throw new Error("User not found.")
  // FK cascades remove the user's account, sessions and memberships.
  await db.delete(user).where(eq(user.id, id))
  return { id }
}
