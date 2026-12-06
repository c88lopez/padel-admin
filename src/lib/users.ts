/** Shared user role definitions used by the user drawer and app settings. */

export const USER_ROLES = [
  "Owner",
  "Admin",
  "Manager",
  "Coach",
  "Front Desk",
  "Player",
] as const

export type UserRole = (typeof USER_ROLES)[number]

// A Player is a login for one of the organization's customers (user.customer_id).
// It isn't staff: it has no permissions and can't open the admin app.
export const PLAYER_ROLE = "Player" satisfies UserRole

// The roles that work in the admin app, which a new user can default to.
export const STAFF_ROLES = USER_ROLES.filter(
  (role): role is Exclude<UserRole, typeof PLAYER_ROLE> => role !== PLAYER_ROLE
)

export type StaffRole = (typeof STAFF_ROLES)[number]

// A Coach user can be a login for one of the organization's coaches
// (user.coach_id). Unlike a Player's customer, the link is optional.
export const COACH_ROLE = "Coach" satisfies UserRole

// The roles whose users can be a coach's login: a Coach, limited to that
// coach's classes, and an Admin who also coaches, whose permissions already
// cover every class.
export const COACH_LINK_ROLES = [
  "Admin",
  COACH_ROLE,
] as const satisfies readonly UserRole[]

/** True for the role whose users are customers, not staff. */
export function isPlayerRole(role: string | null | undefined): boolean {
  return role === PLAYER_ROLE
}

/** True for the roles whose users can be linked to a coach. */
export function linksCoach(role: string | null | undefined): boolean {
  return !!role && (COACH_LINK_ROLES as readonly string[]).includes(role)
}

// Archived users can't sign in.
export const USER_STATUSES = ["active", "archived"] as const

export type UserStatus = (typeof USER_STATUSES)[number]

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  Owner: "Full access, including billing and ownership transfer.",
  Admin: "Manage all club data, users and settings.",
  Manager: "Manage reservations, players and coaches.",
  Coach: "View schedules and manage their own classes.",
  "Front Desk": "Handle bookings and point-of-sale.",
  Player: "A customer's own login. No access to the admin app yet.",
}

const ROLE_LABELS = {
  Owner: "Owner",
  Admin: "Admin",
  Manager: "Manager",
  Coach: "Entrenador",
  "Front Desk": "Recepcionista",
  Player: "Jugador",
} as const satisfies Record<UserRole, string>

/** Spanish display label for a stored role value (unknown values pass through). */
export function roleLabel(role: string): string {
  return role in ROLE_LABELS
    ? ROLE_LABELS[role as keyof typeof ROLE_LABELS]
    : role
}

/** Who did something: the user, and their name as a display snapshot. */
export interface Actor {
  userId: string
  name: string
}
