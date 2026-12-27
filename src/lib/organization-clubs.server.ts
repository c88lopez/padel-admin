import { and, asc, eq } from "drizzle-orm"
import { db } from "@/db"
import { club } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { AppError } from "@/lib/errors"
import { organizationScope } from "@/lib/organization-scope.server"
import { DEFAULT_RESERVATION_SETTINGS } from "@/lib/reservation-settings"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"

// The organization's active clubs, for work that spans them (communications).
// No auth: reaching every club is the caller's to check.

export function listActiveClubs(): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: club.id, name: club.name })
    .from(club)
    .where(
      and(
        eq(club.organizationId, organizationScope()),
        eq(club.status, "active")
      )
    )
    .orderBy(asc(club.name), asc(club.id))
}

/** Checks a club id from the client is one of the organization's. */
export async function requireActiveClub(clubId: string): Promise<void> {
  if (!(await listActiveClubs()).some((c) => c.id === clubId))
    throw new AppError("errors.club.notFound", "Ese club ya no existe.")
}

/**
 * The organization's time zone: its first club's, since clubs are assumed to
 * share one.
 */
export async function organizationTimeZone(): Promise<string> {
  const first = (await listActiveClubs()).at(0)
  if (!first) return DEFAULT_RESERVATION_SETTINGS.timezone
  return withClubScope(
    first.id,
    async () => (await getReservationSettingsRecord(first.id)).timezone
  )
}
