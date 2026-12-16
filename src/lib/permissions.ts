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
  // The organization's coaches: creating, editing and deleting any of them.
  "coaches:manage",
  // Every coach's classes in the club, and their sign-ups.
  "classes:manage",
  // Only the classes of the user's own coach (user.coach_id), and their
  // sign-ups.
  "ownClasses:manage",
  // Only the user's own coach record, without the activities it teaches.
  "ownCoach:manage",
  "tournaments:manage",
  // WhatsApp communications: templates, groups, broadcasts and their settings.
  "communications:manage",
  // Reading a customer's communication log.
  "communications:view",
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
    "classes:manage",
    "tournaments:manage",
    "communications:view",
  ],
  Coach: ["ownClasses:manage", "ownCoach:manage"],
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

/**
 * Whose classes the role manages: every coach's, only those of the user's own
 * coach, or none.
 */
export function classAccess(
  role: string | null | undefined
): "all" | "own" | "none" {
  if (can(role, "classes:manage")) return "all"
  if (can(role, "ownClasses:manage")) return "own"
  return "none"
}

/**
 * True when a user with this access manages a class taught by `classCoachId`.
 * `ownCoachId` is the user's coach, needed for "own" access.
 */
export function managesClassOf(
  access: "all" | "own" | "none",
  ownCoachId: string | null | undefined,
  classCoachId: string | null
): boolean {
  if (access === "all") return true
  return access === "own" && !!ownCoachId && classCoachId === ownCoachId
}
