// Central role-based access model, shared by the server (enforcement) and the
// client (UI gating). Pure and dependency-free so it can be unit-tested and
// imported from anywhere.

import { isPlayerRole, USER_ROLES } from "@/lib/users"
import type { UserRole } from "@/lib/users"

export const PERMISSIONS = [
  "users:manage",
  "settings:manage",
  "customers:manage",
  "reservations:manage",
  "inventory:manage",
  // The organization's product catalog, shared by all its clubs.
  "catalog:manage",
  "coaches:manage",
  "tournaments:manage",
] as const

export type Permission = (typeof PERMISSIONS)[number]

// Every role belongs to a club, so no role reaches beyond it. Club provisioning
// is done through the hidden platform API, never by a user.
const ALL: readonly Permission[] = PERMISSIONS

// What each role is allowed to do. Owner/Admin are full-access; the rest follow
// the role descriptions in users.ts.
const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  Owner: ALL,
  Admin: ALL,
  Manager: [
    "customers:manage",
    "reservations:manage",
    "inventory:manage",
    "coaches:manage",
    "tournaments:manage",
  ],
  Coach: ["coaches:manage"],
  "Front Desk": ["customers:manage", "reservations:manage", "inventory:manage"],
  Player: [],
}

// Roles that reach every active club of their organization. The other roles
// reach the clubs they're assigned to (club_member).
const EVERY_CLUB_ROLES: readonly string[] = ["Owner", "Admin"]

/** True when the role reaches every club of its organization. */
export function reachesEveryClub(role: string | null | undefined): boolean {
  return !!role && EVERY_CLUB_ROLES.includes(role)
}

/**
 * True when the role works in the admin app. Players are customers with a
 * login: they reach no club and every server function turns them away.
 */
export function hasStaffAccess(role: string | null | undefined): boolean {
  return (
    !!role &&
    (USER_ROLES as readonly string[]).includes(role) &&
    !isPlayerRole(role)
  )
}

/** True when users of the role are assigned clubs (club_member). */
export function assignsClubs(role: string | null | undefined): boolean {
  return hasStaffAccess(role) && !reachesEveryClub(role)
}

/** True when the given role is allowed to perform the action. */
export function can(
  role: string | null | undefined,
  permission: Permission
): boolean {
  if (!role) return false
  if (!(role in ROLE_PERMISSIONS)) return false
  return ROLE_PERMISSIONS[role as UserRole].includes(permission)
}
