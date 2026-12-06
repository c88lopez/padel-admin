import { createServerFn } from "@tanstack/react-start"
import { asc, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { account, club, coach, customer, user } from "@/db/schema"
import { auth } from "@/lib/auth"
import { requirePermission, resolveActiveClubId } from "@/lib/auth.server"
import {
  listMemberClubIds,
  listMemberClubs,
  setMemberships,
} from "@/lib/club-members.server"
import { assignsClubs } from "@/lib/permissions"
import { isPlayerRole, USER_ROLES } from "@/lib/users"
import {
  listCoachUserOptions,
  listPlayerCustomerOptions,
  resolveCoachLink,
  resolveCustomerLink,
} from "@/lib/user-links.server"
import type { LinkRefusal, PersonLink } from "@/lib/user-links.server"
import { AppError } from "@/lib/errors"
import { getAppSettingsRecord } from "@/lib/app-settings.server"
import {
  DEFAULT_APP_SETTINGS,
  generateTempPassword,
  passwordPolicyError,
} from "@/lib/app-settings"

const roleSchema = z.enum(USER_ROLES)

// A Player's customer; ignored for the other roles.
const customerIdSchema = z.string().min(1).nullish()

// A Coach's coach, optional; ignored for the other roles.
const coachIdSchema = z.string().min(1).nullish()

const createInput = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  role: roleSchema,
  password: z.string().min(6),
  clubIds: z.array(z.string().min(1)).optional(),
  customerId: customerIdSchema,
  coachId: coachIdSchema,
})

const updateInput = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  role: roleSchema,
  clubIds: z.array(z.string().min(1)).optional(),
  customerId: customerIdSchema,
  coachId: coachIdSchema,
})

// Request-body schemas for the REST routes under src/routes/api/users. Kept
// separate from the drawer-oriented schemas above: POST requires a full body
// while PATCH accepts any subset of fields. Strict, so a caller still sending
// the removed `clubId` gets a 400 instead of having it silently ignored.
export const userApiCreateInput = z
  .object({
    name: z.string().min(1),
    email: z.string().email(),
    role: roleSchema,
    password: z.string().min(6),
    clubIds: z.array(z.string().min(1)).optional(),
    customerId: customerIdSchema,
    coachId: coachIdSchema,
  })
  .strict()

export const userApiPatchInput = z
  .object({
    name: z.string().min(1).optional(),
    email: z.string().email().optional(),
    role: roleSchema.optional(),
    clubIds: z.array(z.string().min(1)).optional(),
    customerId: customerIdSchema,
    coachId: coachIdSchema,
  })
  .strict()

// The clubs a user is assigned to. Owners and Admins reach every club of the
// organization, and Players none, so they get none. The other roles need at
// least one: the
// given clubs, else the ones they have, else the caller's active club. Only
// Owner and Admin manage users, so any club of the organization can be
// assigned; the lookup runs in the organization's scope, so another's clubs
// aren't found.
async function resolveClubIds(
  role: string,
  activeClubId: string | null,
  clubIds: string[] | undefined,
  current: string[]
): Promise<string[]> {
  if (!assignsClubs(role)) return []
  let ids = clubIds && clubIds.length > 0 ? [...new Set(clubIds)] : current
  if (ids.length === 0) {
    if (!activeClubId)
      throw new AppError(
        "errors.user.selectClub",
        "Selecciona un club para este usuario."
      )
    ids = [activeClubId]
  }
  const found = await db
    .select({ id: club.id })
    .from(club)
    .where(inArray(club.id, ids))
  if (found.length !== ids.length) {
    throw new AppError(
      "errors.user.invalidClub",
      "Selección de club no válida."
    )
  }
  return ids
}

const CUSTOMER_LINK_ERRORS: Record<LinkRefusal, [string, string]> = {
  required: [
    "errors.user.selectCustomer",
    "Selecciona el cliente de este jugador.",
  ],
  notFound: ["errors.customer.notFound", "Ese cliente ya no existe."],
  taken: ["errors.user.customerTaken", "Ese cliente ya tiene un usuario."],
}

const COACH_LINK_ERRORS: Record<LinkRefusal, [string, string]> = {
  required: ["errors.user.selectCoach", "Selecciona el entrenador."],
  notFound: ["errors.coach.notFound", "Ese entrenador ya no existe."],
  taken: ["errors.user.coachTaken", "Ese entrenador ya tiene un usuario."],
}

function linkedId(
  link: PersonLink,
  errors: Record<LinkRefusal, [string, string]>
): string | null {
  if (!link.ok) throw new AppError(...errors[link.reason])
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

// Ensures the user exists in the caller's organization. The query runs in its
// scope, so another organization's users aren't found.
async function assertManageable(targetId: string): Promise<void> {
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, targetId))
    .limit(1)
  if (rows.length === 0)
    throw new AppError("errors.user.notFound", "Usuario no encontrado.")
}

// The active club's password policy (Settings → Users → Security).
async function passwordPolicy(activeClubId: string | null) {
  if (!activeClubId) return DEFAULT_APP_SETTINGS.security
  return (await getAppSettingsRecord(activeClubId)).security
}

async function hashPassword(password: string): Promise<string> {
  const ctx = await auth.$context
  return ctx.password.hash(password)
}

// Every user of the organization (the query runs in its scope).
export const listUsers = createServerFn({ method: "GET" }).handler(async () => {
  await requirePermission("users:manage")
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      customerId: user.customerId,
      customerName: customer.fullName,
      coachId: user.coachId,
      coachName: coach.name,
      createdAt: user.createdAt,
    })
    .from(user)
    .leftJoin(customer, eq(customer.id, user.customerId))
    .leftJoin(coach, eq(coach.id, user.coachId))
    .orderBy(asc(user.createdAt))
  const clubs = await listMemberClubs(rows.map((r) => r.id))
  return rows.map((r) => ({ ...r, clubs: clubs.get(r.id) ?? [] }))
})

// The customers a Player user can be created for, with the login each has.
export const listPlayerCustomers = createServerFn({ method: "GET" }).handler(
  async () => {
    await requirePermission("users:manage")
    return listPlayerCustomerOptions()
  }
)

// The coaches a Coach user can be linked to, with the login each has.
export const listCoachUsers = createServerFn({ method: "GET" }).handler(
  async () => {
    await requirePermission("users:manage")
    return listCoachUserOptions()
  }
)

export const createUser = createServerFn({ method: "POST" })
  .validator((data: unknown) => createInput.parse(data))
  .handler(async ({ data }) => {
    const session = await requirePermission("users:manage")
    const activeClubId = await resolveActiveClubId(session.user)
    const policyError = passwordPolicyError(
      await passwordPolicy(activeClubId),
      data.password
    )
    if (policyError) throw new AppError("errors.user.weakPassword", policyError)
    const clubIds = await resolveClubIds(
      data.role,
      activeClubId,
      data.clubIds,
      []
    )
    const links = await personLinks(data.role, data)

    const existing = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, data.email))
      .limit(1)
    if (existing.length > 0) {
      throw new AppError(
        "errors.user.emailExists",
        "Ya existe un usuario con este correo."
      )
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
    return { id }
  })

export const updateUser = createServerFn({ method: "POST" })
  .validator((data: unknown) => updateInput.parse(data))
  .handler(async ({ data }) => {
    const session = await requirePermission("users:manage")
    const activeClubId = await resolveActiveClubId(session.user)
    await assertManageable(data.id)
    // A Player can't open the admin app, so nobody can lock themselves out.
    if (data.id === session.user.id && isPlayerRole(data.role)) {
      throw new AppError(
        "errors.user.cannotDemoteSelf",
        "No puedes quitarte el acceso al panel."
      )
    }

    const clubIds = await resolveClubIds(
      data.role,
      activeClubId,
      data.clubIds,
      await listMemberClubIds(data.id)
    )
    const links = await personLinks(data.role, data, data.id)

    const clash = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, data.email))
      .limit(1)
    if (clash.length > 0 && clash[0].id !== data.id) {
      throw new AppError(
        "errors.user.emailExists",
        "Ya existe un usuario con este correo."
      )
    }

    await db
      .update(user)
      .set({
        name: data.name,
        email: data.email,
        role: data.role,
        ...links,
        updatedAt: new Date(),
      })
      .where(eq(user.id, data.id))
    await setMemberships(data.id, clubIds)
    return { id: data.id }
  })

export const resetUserPassword = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const session = await requirePermission("users:manage")
    const activeClubId = await resolveActiveClubId(session.user)
    await assertManageable(data.id)
    const tempPassword = generateTempPassword(
      await passwordPolicy(activeClubId)
    )
    const hashed = await hashPassword(tempPassword)
    const updated = await db
      .update(account)
      .set({ password: hashed, updatedAt: new Date() })
      .where(eq(account.userId, data.id))
      .returning({ id: account.id })
    if (updated.length === 0) {
      throw new AppError(
        "errors.user.noPasswordReset",
        "Este usuario no tiene acceso con contraseña para restablecer."
      )
    }
    return { tempPassword }
  })

export const setUserArchived = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ id: z.string().min(1), archived: z.boolean() }).parse(data)
  )
  .handler(async ({ data }) => {
    const session = await requirePermission("users:manage")
    await assertManageable(data.id)
    if (data.archived && data.id === session.user.id) {
      throw new AppError(
        "errors.user.cannotArchiveSelf",
        "No puedes archivar tu propia cuenta."
      )
    }
    await db
      .update(user)
      .set({
        status: data.archived ? "archived" : "active",
        updatedAt: new Date(),
      })
      .where(eq(user.id, data.id))
    return { id: data.id }
  })

export const deleteUser = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const session = await requirePermission("users:manage")
    await assertManageable(data.id)
    if (data.id === session.user.id) {
      throw new AppError(
        "errors.user.cannotDeleteSelf",
        "No puedes eliminar tu propia cuenta."
      )
    }
    await db.delete(user).where(eq(user.id, data.id))
    return { id: data.id }
  })
