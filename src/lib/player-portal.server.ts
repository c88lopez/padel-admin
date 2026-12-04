import { and, asc, eq, gte, lte } from "drizzle-orm"
import { db } from "@/db"
import {
  activity,
  club,
  coach,
  coachClass,
  coachClassAttendee,
  customer,
  reservation,
  space,
  user,
} from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { activityDisplayName } from "@/lib/activities/templates"
import { spaceDisplayName } from "@/lib/activities/spaces"
import { AppError } from "@/lib/errors"
import { organizationScope } from "@/lib/organization-scope.server"
import { PLAYER_SCHEDULE_DAYS } from "@/lib/player-schedule"
import type { ScheduleItem } from "@/lib/player-schedule"
import { addDays } from "@/lib/recurrence"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { todayInZone } from "@/lib/tz"
import { updateCustomerContact } from "@/lib/customers.server"

// Data access for a Player's own pages (no auth): their schedule and profile.
// The caller passes the customer from requirePlayer, never a client id.

// One club's upcoming bookings and classes for the customer, from the club's
// today (in its time zone) for PLAYER_SCHEDULE_DAYS.
async function clubSchedule(
  clubId: string,
  clubName: string,
  customerId: string
): Promise<ScheduleItem[]> {
  const { timezone } = await getReservationSettingsRecord(clubId)
  const from = todayInZone(timezone)
  const to = addDays(from, PLAYER_SCHEDULE_DAYS)

  const bookings = await db
    .select({
      id: reservation.id,
      date: reservation.date,
      startTime: reservation.startTime,
      durationMinutes: reservation.durationMinutes,
      space: { name: space.name, type: space.type },
    })
    .from(reservation)
    .innerJoin(space, eq(space.id, reservation.spaceId))
    .where(
      and(
        eq(reservation.clubId, clubId),
        eq(reservation.customerId, customerId),
        gte(reservation.date, from),
        lte(reservation.date, to)
      )
    )

  const classes = await db
    .select({
      id: coachClass.id,
      date: coachClass.date,
      startTime: coachClass.startTime,
      durationMinutes: coachClass.durationMinutes,
      space: { name: space.name, type: space.type },
      activity: {
        id: activity.id,
        name: activity.name,
        templateKey: activity.templateKey,
        active: activity.active,
      },
      coachName: coach.name,
    })
    .from(coachClassAttendee)
    .innerJoin(coachClass, eq(coachClass.id, coachClassAttendee.coachClassId))
    .innerJoin(space, eq(space.id, coachClass.spaceId))
    .innerJoin(activity, eq(activity.id, coachClass.activityId))
    .leftJoin(coach, eq(coach.id, coachClass.coachId))
    .where(
      and(
        eq(coachClassAttendee.clubId, clubId),
        eq(coachClassAttendee.customerId, customerId),
        gte(coachClass.date, from),
        lte(coachClass.date, to)
      )
    )

  return [
    ...bookings.map((b) => ({
      kind: "reservation" as const,
      id: b.id,
      clubName,
      date: b.date,
      startTime: b.startTime,
      durationMinutes: b.durationMinutes,
      spaceName: spaceDisplayName(b.space),
      activityName: null,
      coachName: null,
    })),
    ...classes.map((c) => ({
      kind: "class" as const,
      id: c.id,
      clubName,
      date: c.date,
      startTime: c.startTime,
      durationMinutes: c.durationMinutes,
      spaceName: spaceDisplayName(c.space),
      activityName: activityDisplayName(c.activity),
      coachName: c.coachName,
    })),
  ]
}

/**
 * The customer's upcoming bookings and classes in every active club of the
 * organization. Bookings and classes are club-scoped, so each club is read in
 * its own scope.
 */
export async function listPlayerSchedule(
  customerId: string
): Promise<ScheduleItem[]> {
  const clubs = await db
    .select({ id: club.id, name: club.name })
    .from(club)
    .where(eq(club.status, "active"))
    .orderBy(asc(club.createdAt), asc(club.id))
  const perClub = await Promise.all(
    clubs.map((c) =>
      withClubScope(c.id, () => clubSchedule(c.id, c.name, customerId))
    )
  )
  return perClub.flat()
}

export interface PlayerProfile {
  fullName: string
  email: string
  phone: string
  birthDate: string | null
}

export async function getPlayerProfile(
  customerId: string
): Promise<PlayerProfile> {
  const rows = await db
    .select({
      fullName: customer.fullName,
      email: customer.email,
      phone: customer.phone,
      birthDate: customer.birthDate,
    })
    .from(customer)
    .where(
      and(
        eq(customer.id, customerId),
        eq(customer.organizationId, organizationScope())
      )
    )
    .limit(1)
  const row = rows.at(0)
  if (!row)
    throw new AppError("errors.customer.notFound", "Ese cliente ya no existe.")
  return row
}

/**
 * Saves the Player's contact details on their customer, for every club, and
 * makes the email their sign-in email too.
 */
export async function updatePlayerProfile(
  userId: string,
  customerId: string,
  data: { email: string; phone: string; birthDate: string | null }
): Promise<void> {
  const clash = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, data.email))
    .limit(1)
  if (clash.length > 0 && clash[0].id !== userId) {
    throw new AppError(
      "errors.user.emailExists",
      "Ya existe un usuario con este correo."
    )
  }
  await updateCustomerContact(customerId, data)
  await db
    .update(user)
    .set({ email: data.email, updatedAt: new Date() })
    .where(eq(user.id, userId))
}
