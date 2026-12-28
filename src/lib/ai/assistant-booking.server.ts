import { and, count, eq, gte, isNotNull, sql } from "drizzle-orm"
import { db } from "@/db"
import { conversation, reservation } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { listActivityRecords } from "@/lib/activities.server"
import type { ActivityRecord } from "@/lib/activities.server"
import { bookingDurations } from "@/lib/activities/config"
import { spaceDisplayName } from "@/lib/activities/spaces"
import {
  activityDisplayName,
  activityProvides,
  getTemplate,
} from "@/lib/activities/templates"
import { sameName } from "@/lib/assistant"
import type { ClubPlace } from "@/lib/assistant"
import {
  ASSISTANT_NAME,
  BOT_MAX_BOOKINGS,
  offerStands,
  sameBooking,
} from "@/lib/assistant-booking"
import type {
  BookingOffer,
  BookingRequest,
  BookingText,
} from "@/lib/assistant-booking"
import { requireOrganizationCustomer } from "@/lib/customers.server"
import { AppError } from "@/lib/errors"
import { slotsOverlap, timeToMin } from "@/lib/reservation-overlap"
import { weekdayKey } from "@/lib/reservation-settings"
import {
  assertBookingAllowed,
  getReservationSettingsRecord,
} from "@/lib/reservation-settings.server"
import { createReservationRecord } from "@/lib/reservations.server"
import { listSpaceRecords, occupiedSlots } from "@/lib/spaces.server"
import { todayInZone } from "@/lib/tz"

// The bookings the customer assistant makes by itself, when the organization
// allows it (organization_communications.bot_can_book). The model only says
// what the customer wants: here it's checked against the club's rules,
// offered, and booked once a later message accepts it.

export interface BookingContext {
  conversationId: string
  clubs: readonly ClubPlace[]
  customerId: string
  // The conversation's last offer, as it was when the message was taken.
  offer: BookingOffer | null
  message: { id: string; receivedAt: Date }
  now: Date
}

export interface BookingWish {
  club: ClubPlace
  activity?: string
  date: string
  time: string
  durationMinutes?: number
}

export type BookingResult =
  | { error: string }
  | { offered: Omit<BookingOffer, "offeredAt">; text: BookingText }
  | {
      booked: { id: string; clubId: string }
      text: BookingText & { space: string }
    }

const taken = {
  error:
    "Ese horario no está libre. Consultá availability y ofrecele otros horarios.",
}

/** The club's activity the customer means, or what to ask them. */
function chooseActivity(
  activities: readonly ActivityRecord[],
  wanted: string | undefined,
  offered: string | undefined
): ActivityRecord | { error: string } {
  const name = wanted?.trim()
  const found = name
    ? activities.filter(
        (a) =>
          sameName(activityDisplayName(a), name) ||
          sameName(getTemplate(a.templateKey)?.name ?? "", name)
      )
    : offered
      ? activities.filter((a) => a.id === offered)
      : activities
  if (found.length === 1) return found[0]
  const names = activities.map(activityDisplayName).join(", ")
  return {
    error: names
      ? `Preguntale qué actividad quiere: ${names}.`
      : "En esa sede no se toman reservas: usá handOff.",
  }
}

async function freeSpaces(request: BookingRequest) {
  const spaces = (await listSpaceRecords(request.clubId)).filter(
    (s) => s.active && s.activityId === request.activityId
  )
  const busy = await occupiedSlots(
    request.clubId,
    spaces.map((s) => s.id),
    request.date
  )
  return spaces.filter(
    (s) => !(busy.get(s.id) ?? []).some((b) => slotsOverlap(request, b))
  )
}

/** The customer's upcoming bookings made by the assistant, in every club. */
async function assistantBookings(ctx: BookingContext): Promise<number> {
  const perClub = await Promise.all(
    ctx.clubs.map(({ id }) =>
      withClubScope(id, async () => {
        const { timezone } = await getReservationSettingsRecord(id)
        const [row] = await db
          .select({ n: count() })
          .from(reservation)
          .where(
            and(
              eq(reservation.clubId, id),
              eq(reservation.customerId, ctx.customerId),
              isNotNull(reservation.sourceMessageId),
              gte(reservation.date, todayInZone(timezone, ctx.now))
            )
          )
        return row.n
      })
    )
  )
  return perClub.reduce((sum, n) => sum + n, 0)
}

/**
 * Uses the offer up, so two messages accepting it at once book it only once.
 */
async function takeOffer(
  conversationId: string,
  offer: BookingOffer
): Promise<boolean> {
  const rows = await db
    .update(conversation)
    .set({ botOffer: null })
    .where(
      and(
        eq(conversation.id, conversationId),
        sql`${conversation.botOffer}->>'offeredAt' = ${offer.offeredAt}`
      )
    )
    .returning({ id: conversation.id })
  return rows.length > 0
}

const refusal = (error: unknown): { error: string } => {
  if (error instanceof AppError) return { error: error.message }
  throw error
}

/**
 * What the customer asked for, checked like a staff booking: an offer to send
 * them or, when it's the one they were already sent and this message came
 * after it, the booking made. An error says what to tell or ask them.
 */
export async function requestBooking(
  ctx: BookingContext,
  wish: BookingWish
): Promise<BookingResult> {
  // What a short "sí, reservalo" leaves out is what was offered.
  const standing = offerStands(
    ctx.offer,
    ctx.customerId,
    ctx.message.receivedAt
  )
    ? ctx.offer
    : null
  const offer =
    standing?.clubId === wish.club.id &&
    standing.date === wish.date &&
    standing.startTime === wish.time
      ? standing
      : null
  if ((await assistantBookings(ctx)) >= BOT_MAX_BOOKINGS)
    return {
      error: `Ya tiene ${BOT_MAX_BOOKINGS} reservas próximas hechas por acá: esta la tiene que hacer el club. Usá handOff.`,
    }
  return withClubScope(wish.club.id, async () => {
    const clubId = wish.club.id
    const settings = await getReservationSettingsRecord(clubId)
    const activities = (await listActivityRecords(clubId)).filter(
      (a) => a.active && activityProvides(a, "bookings")
    )
    const activity = chooseActivity(
      activities,
      wish.activity,
      offer?.activityId
    )
    if ("error" in activity) return activity
    const durations = bookingDurations(activities, activity.id)
    const durationMinutes =
      wish.durationMinutes ??
      offer?.durationMinutes ??
      (durations.includes(settings.defaultBookingLength)
        ? settings.defaultBookingLength
        : durations[0])
    if (!durations.includes(durationMinutes))
      return {
        error: `Esa duración no se puede. Las que hay, en minutos: ${durations.join(", ")}.`,
      }
    const request: BookingRequest = {
      clubId,
      activityId: activity.id,
      date: wish.date,
      startTime: wish.time,
      durationMinutes,
    }
    try {
      await assertBookingAllowed(clubId, request)
    } catch (error) {
      return refusal(error)
    }
    // Staff can book at any minute; the assistant, only what it offers.
    const { open } = settings.hours[weekdayKey(wish.date)]
    if ((timeToMin(wish.time) - timeToMin(open)) % settings.slotDuration !== 0)
      return taken

    const own = await db
      .select({ id: reservation.id })
      .from(reservation)
      .where(
        and(
          eq(reservation.clubId, clubId),
          eq(reservation.customerId, ctx.customerId),
          eq(reservation.date, wish.date),
          eq(reservation.startTime, wish.time)
        )
      )
    if (own.length > 0)
      return { error: "Ya tiene una reserva ese día a esa hora: decíselo." }
    const free = await freeSpaces(request)
    if (free.length === 0) return taken
    const text: BookingText = {
      date: request.date,
      startTime: request.startTime,
      durationMinutes,
      club: wish.club.name,
      activity: activityDisplayName(activity),
    }
    if (
      !offer ||
      !sameBooking(offer, request) ||
      !(await takeOffer(ctx.conversationId, offer))
    )
      return { offered: { ...request, customerId: ctx.customerId }, text }

    const customer = await requireOrganizationCustomer(ctx.customerId)
    for (const candidate of free) {
      try {
        const created = await createReservationRecord(clubId, {
          spaceId: candidate.id,
          customerName: customer.fullName,
          customerId: customer.id,
          bookedBy: ASSISTANT_NAME,
          bookedByUserId: null,
          date: request.date,
          startTime: request.startTime,
          durationMinutes,
          paymentStatus: "unpaid",
          sourceMessageId: ctx.message.id,
        })
        return {
          booked: { id: created.id, clubId },
          text: { ...text, space: spaceDisplayName(candidate) },
        }
      } catch (error) {
        // Taken a moment ago: the next free one will do.
        if (
          error instanceof AppError &&
          (error.code === "errors.reservation.conflict" ||
            error.code === "errors.space.classConflict")
        )
          continue
        return refusal(error)
      }
    }
    return taken
  })
}
