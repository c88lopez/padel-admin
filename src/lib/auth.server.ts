import { getCookie, getRequest } from "@tanstack/react-start/server"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { user as userTable } from "@/db/schema"
import { currentOrganizationId, setRequestClub } from "@/db/tenant"
import { auth } from "@/lib/auth"
import { chooseActiveClub } from "@/lib/active-club"
import { listAccessibleClubIds } from "@/lib/club-members.server"
import { can, classAccess, hasStaffAccess } from "@/lib/permissions"
import type { Permission } from "@/lib/permissions"
import { AppError } from "@/lib/errors"
import { isPlayerRole } from "@/lib/users"
import type { ClassWriter } from "@/lib/class-access.server"

// Cookie that records which club the user is currently acting as, among the
// clubs they reach. Host-only, so each organization has its own.
export const ACTIVE_CLUB_COOKIE = "active_club_id"

// Server-only auth helpers. Lives in a `.server.ts` module so the server-only
// imports never reach a client bundle — only call these from inside server
// function handlers.

/**
 * Guards a server function: throws if there is no authenticated session, if
 * the account has since been archived, or if it isn't staff (a Player).
 */
export async function requireSession() {
  const { headers } = getRequest()
  const session = await auth.api.getSession({ headers })
  if (!session || session.user.status === "archived") {
    throw new AppError("errors.unauthorized", "No autorizado")
  }
  if (!hasStaffAccess(session.user.role)) {
    throw new AppError("errors.noStaffAccess", "Acceso denegado")
  }
  return session
}

/**
 * Guards a Player's own server functions: an active Player session, and the
 * customer it's the login for. Everything a Player reads or changes is that
 * customer's, never an id from the client.
 */
export async function requirePlayer() {
  const { headers } = getRequest()
  const session = await auth.api.getSession({ headers })
  if (!session || session.user.status === "archived") {
    throw new AppError("errors.unauthorized", "No autorizado")
  }
  if (!isPlayerRole(session.user.role)) {
    throw new AppError("errors.forbidden", "Acceso denegado")
  }
  const rows = await db
    .select({ customerId: userTable.customerId })
    .from(userTable)
    .where(eq(userTable.id, session.user.id))
    .limit(1)
  const customerId = rows.at(0)?.customerId
  if (!customerId) {
    throw new AppError(
      "errors.player.noCustomer",
      "Tu cuenta no está vinculada a ningún cliente. Pídele al club que la vincule."
    )
  }
  return { session, customerId }
}

/**
 * Guards a server function: requires an authenticated session whose role is
 * allowed to perform the given action. Throws otherwise.
 */
export async function requirePermission(permission: Permission) {
  const session = await requireSession()
  if (!can(session.user.role, permission)) {
    throw new AppError("errors.forbidden", "Acceso denegado")
  }
  return session
}

/**
 * Resolves the club the current request acts within: the club chosen via the
 * active-club cookie when the user reaches it, otherwise their default club
 * (their first). Null when they reach none, so every page fails closed.
 *
 * Also scopes the rest of the request to that club for row-level security
 * (src/db/tenant.ts): club-scoped tables only show its rows from here on.
 */
export async function resolveActiveClubId(user: {
  id: string
  role?: string | null
}): Promise<string | null> {
  const clubId = chooseActiveClub(
    await listAccessibleClubIds(user),
    getCookie(ACTIVE_CLUB_COOKIE)
  )
  if (clubId) setRequestClub(clubId)
  return clubId
}

/**
 * The active club for the current authenticated request. Throws if no club is
 * available. Use for scoping reads.
 */
export async function currentClubId(): Promise<string> {
  const session = await requireSession()
  const clubId = await resolveActiveClubId(session.user)
  if (!clubId)
    throw new AppError(
      "errors.noClub",
      "No hay ningún club disponible para esta cuenta."
    )
  return clubId
}

/**
 * Guards a club-scoped write: requires the permission and a concrete active
 * club. Returns the active club id to stamp/scope the mutation.
 */
export async function requireClubId(permission: Permission): Promise<string> {
  const session = await requirePermission(permission)
  const clubId = await resolveActiveClubId(session.user)
  if (!clubId) {
    throw new AppError(
      "errors.clubContextRequired",
      "Esta acción requiere un club activo."
    )
  }
  return clubId
}

/** A Coach user acting as its coach without one linked. */
export function coachNotLinked(): AppError {
  return new AppError(
    "errors.coach.noLink",
    "Tu cuenta no está vinculada a ningún entrenador. Pídele a un administrador que la vincule."
  )
}

/**
 * Guards a class write: a role that manages classes and an active club. A
 * Coach also needs a linked coach, and is limited to it.
 */
export async function requireClassWriter(): Promise<ClassWriter> {
  const session = await requireSession()
  const access = classAccess(session.user.role)
  if (access === "none") {
    throw new AppError("errors.forbidden", "Acceso denegado")
  }
  const ownCoachId = access === "own" ? (session.user.coachId ?? null) : null
  if (access === "own" && !ownCoachId) throw coachNotLinked()
  const clubId = await resolveActiveClubId(session.user)
  if (!clubId) {
    throw new AppError(
      "errors.clubContextRequired",
      "Esta acción requiere un club activo."
    )
  }
  return { clubId, ownCoachId }
}

/**
 * The request's organization, picked by its host
 * (tenant-scope-middleware.ts). Throws outside one.
 */
export function requireOrganizationId(): string {
  const id = currentOrganizationId()
  if (!id)
    throw new AppError(
      "errors.organization.notFound",
      "No se encontró la organización."
    )
  return id
}
