import { tool } from "ai"
import { and, asc, eq, gte, inArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { reservation, space } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import {
  freeStartTimes,
  matchClubs,
  mentionsClub,
  sameName,
} from "@/lib/assistant"
import type { ClubPlace } from "@/lib/assistant"
import { listActivityRecords } from "@/lib/activities.server"
import { bookingDurations } from "@/lib/activities/config"
import { spaceDisplayName } from "@/lib/activities/spaces"
import {
  activityDisplayName,
  activityProvides,
  getTemplate,
} from "@/lib/activities/templates"
import {
  bookingDateText,
  confirmationLabel,
} from "@/lib/reservation-confirmation"
import type { ConfirmationAnswer } from "@/lib/reservation-confirmation"
import { recordConfirmationAnswer } from "@/lib/reservation-confirmation-store.server"
import { timeToMin } from "@/lib/reservation-overlap"
import { weekdayKey, weekdayLabel } from "@/lib/reservation-settings"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { listSpaceRecords, occupiedSlots } from "@/lib/spaces.server"
import {
  calendarDaysBetween,
  nowInZone,
  todayInZone,
  zonedWallTimeToUtcMs,
} from "@/lib/tz"

// The customer assistant's tools (none of the staff ones): reads about the
// organization's clubs and the conversation's own customers, saving whether
// they come to a booking, and handing off to staff. Customers belong to the organization, so free times and
// bookings are read in every club, each in its own scope (row-level security
// shows one club at a time). Answers are data for the model, in Spanish.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

interface AvailabilityInput {
  date: string
  activity?: string
  durationMinutes?: number
}

/** A club's free times on a date, per activity with bookings. */
async function clubAvailability(
  clubId: string,
  input: AvailabilityInput,
  now: Date
) {
  const settings = await getReservationSettingsRecord(clubId)
  const today = todayInZone(settings.timezone, now)
  const days = calendarDaysBetween(today, input.date)
  if (days < 0) return { error: "Esa fecha ya pasó." }
  if (days > settings.maxAdvanceDays)
    return {
      error: `Se puede reservar hasta ${settings.maxAdvanceDays} días antes.`,
    }
  const hours = settings.hours[weekdayKey(input.date)]
  const day = { date: input.date, weekday: weekdayLabel(input.date) }
  if (hours.closed) return { ...day, closed: true }

  const activities = (await listActivityRecords(clubId)).filter(
    (a) => a.active && activityProvides(a, "bookings")
  )
  // By the club's name for it or the template's: another club may have
  // renamed the activity the customer asks for.
  const wanted = input.activity?.trim()
  const chosen = activities.filter(
    (a) =>
      !wanted ||
      sameName(activityDisplayName(a), wanted) ||
      sameName(getTemplate(a.templateKey)?.name ?? "", wanted)
  )
  const spaces = (await listSpaceRecords(clubId)).filter((s) => s.active)
  const busy = await occupiedSlots(
    clubId,
    spaces.map((s) => s.id),
    input.date
  )
  // Today, nothing sooner than the club's minimum notice.
  const earliest =
    days === 0
      ? timeToMin(nowInZone(settings.timezone, now).time) +
        settings.minAdvanceHours * 60
      : 0
  if (earliest >= 24 * 60) return { ...day, freeTimes: [] }
  return {
    ...day,
    open: hours.open,
    close: hours.close,
    activities: (chosen.length > 0 ? chosen : activities).map((a) => {
      const durations = bookingDurations(activities, a.id)
      const duration =
        input.durationMinutes && durations.includes(input.durationMinutes)
          ? input.durationMinutes
          : durations.includes(settings.defaultBookingLength)
            ? settings.defaultBookingLength
            : durations[0]
      return {
        activity: activityDisplayName(a),
        durationMinutes: duration,
        otherDurations: durations.filter((d) => d !== duration),
        freeTimes: freeStartTimes({
          hours,
          step: settings.slotDuration,
          duration,
          notBeforeMinutes: earliest,
          spaces: spaces
            .filter((s) => s.activityId === a.id)
            .map((s) => ({ busy: busy.get(s.id) ?? [] })),
        }),
      }
    }),
  }
}

const unknownClub = (clubs: readonly ClubPlace[]) => ({
  error: `No hay una sede con ese nombre o dirección. Las sedes: ${clubs.map((c) => c.name).join(", ")}.`,
})

// How the model asks for every club when one is the default.
const EVERY_CLUB = "todas"

/** Free times in the clubs `club` names; without one, in `home` or every one. */
async function availability(
  clubs: readonly ClubPlace[],
  home: ClubPlace | undefined,
  { club, ...input }: AvailabilityInput & { club?: string },
  now: Date
) {
  const named = club?.trim()
  const wanted =
    home && !named
      ? [home]
      : !named || sameName(named, EVERY_CLUB)
        ? clubs
        : matchClubs(clubs, named)
  if (wanted.length === 0) return unknownClub(clubs)
  return {
    clubs: await Promise.all(
      wanted.map(async ({ id, name, address }) => ({
        club: name,
        ...(address ? { address } : {}),
        ...(await withClubScope(id, () => clubAvailability(id, input, now))),
      }))
    ),
  }
}

const MAX_BOOKINGS = 10

/** The customers' upcoming bookings in one club. */
async function clubBookings(
  clubId: string,
  customerIds: readonly string[],
  now: Date
) {
  const { timezone } = await getReservationSettingsRecord(clubId)
  const rows = await db
    .select({
      date: reservation.date,
      startTime: reservation.startTime,
      durationMinutes: reservation.durationMinutes,
      customerName: reservation.customerName,
      confirmation: reservation.confirmationStatus,
      spaceName: space.name,
      spaceType: space.type,
    })
    .from(reservation)
    .innerJoin(space, eq(space.id, reservation.spaceId))
    .where(
      and(
        eq(reservation.clubId, clubId),
        inArray(reservation.customerId, [...customerIds]),
        gte(reservation.date, todayInZone(timezone, now))
      )
    )
    .orderBy(asc(reservation.date), asc(reservation.startTime))
    .limit(MAX_BOOKINGS)
  return rows.map((r) => ({
    date: r.date,
    weekday: weekdayLabel(r.date),
    time: r.startTime,
    durationMinutes: r.durationMinutes,
    space: spaceDisplayName({ name: r.spaceName, type: r.spaceType }),
    name: r.customerName,
    confirmation: confirmationLabel(r.confirmation),
  }))
}

/** The customers' next bookings across the clubs, soonest first. */
async function upcomingBookings(
  clubs: readonly ClubPlace[],
  customerIds: readonly string[],
  now: Date
) {
  if (customerIds.length === 0)
    return { error: "No sabemos quién es: no hay reservas para mostrar." }
  const perClub = await Promise.all(
    clubs.map(async ({ id, name }) =>
      (await withClubScope(id, () => clubBookings(id, customerIds, now))).map(
        (b) => ({ club: name, ...b })
      )
    )
  )
  return {
    bookings: perClub
      .flat()
      .sort((a, b) =>
        `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)
      )
      .slice(0, MAX_BOOKINGS),
  }
}

const TIME_RE = /^\d{2}:\d{2}$/

/** The customers' bookings at a date and time, not started, in the clubs. */
async function bookingsAt(
  clubs: readonly ClubPlace[],
  customerIds: readonly string[],
  { date, time }: { date: string; time: string },
  now: Date
) {
  if (customerIds.length === 0) return []
  const perClub = await Promise.all(
    clubs.map((club) =>
      withClubScope(club.id, async () => {
        const { timezone } = await getReservationSettingsRecord(club.id)
        if (zonedWallTimeToUtcMs(date, time, timezone) <= now.getTime())
          return []
        const rows = await db
          .select({ id: reservation.id })
          .from(reservation)
          .where(
            and(
              eq(reservation.clubId, club.id),
              inArray(reservation.customerId, [...customerIds]),
              eq(reservation.date, date),
              eq(reservation.startTime, time)
            )
          )
        return rows.map((r) => ({ id: r.id, club }))
      })
    )
  )
  return perClub.flat()
}

const answerTool = (
  { clubs, customerIds, thread, now, message, onHandOff }: CustomerToolContext,
  answer: ConfirmationAnswer
) =>
  tool({
    description:
      answer === "confirm"
        ? "Guarda que el cliente confirma que va a una reserva que ya tiene. No sirve para reservar."
        : "Guarda que el cliente no va a ir a una reserva que ya tiene, o la quiere cancelar, y le avisa al club, que decide. No la borra.",
    inputSchema: z.object({
      date: z.string().regex(DATE_RE).describe("YYYY-MM-DD"),
      time: z.string().regex(TIME_RE).describe("La hora de inicio, HH:MM"),
      club: z
        .string()
        .max(200)
        .optional()
        .describe("La sede, si tiene reservas a esa hora en varias."),
    }),
    execute: async ({ date, time, club }) => {
      const found = await bookingsAt(
        club?.trim() ? matchClubs(clubs, club) : clubs,
        customerIds,
        { date, time },
        now
      )
      if (found.length === 0)
        return {
          error:
            "No tiene una reserva próxima ese día a esa hora. Mirá myBookings.",
        }
      if (found.length > 1)
        return {
          error:
            "Hay más de una reserva a esa hora: preguntale por cuál, o usá handOff.",
        }
      const [booking] = found
      await withClubScope(booking.club.id, () =>
        recordConfirmationAnswer(booking.club.id, booking.id, {
          answer,
          response: thread.at(-1) ?? "",
          messageId: message.id,
          at: message.receivedAt,
        })
      )
      if (answer === "confirm")
        return { ok: true, tell: "Decile que quedó confirmada." }
      onHandOff({
        reason: `No va a la reserva del ${bookingDateText(date)} a las ${time} en ${booking.club.name}`,
        clubId: booking.club.id,
      })
      return {
        ok: true,
        tell: "Decile que el club recibió su cancelación y le va a responder por acá. No digas que ya está cancelada.",
      }
    },
  })

export interface HandOff {
  reason: string
  // The club it's for, when the customer means a single one.
  clubId: string | null
}

const handOffTool = (
  { clubs, homeClubId, thread, onHandOff }: CustomerToolContext,
  // Whether this answer looked in every club: it's to offer them, not to book.
  lookedEverywhere: () => boolean
) => {
  const home = clubs.find((c) => c.id === homeClubId)
  return tool({
    description:
      "Pasa la conversación al equipo del club: cuando piden una persona, reservar o cambiar algo, es un reclamo, o no sabés la respuesta.",
    inputSchema: z.object({
      reason: z
        .string()
        .max(200)
        .describe(
          "Para el club: qué quiere el cliente, con día, hora y duración si es una reserva."
        ),
      club: z
        .string()
        .max(200)
        .optional()
        .describe(
          home
            ? `La sede de la que habla el cliente: ${home.name} si no nombró otra.`
            : "La sede, si hay varias y el cliente dijo cuál. Si no la dijo, no la completes."
        ),
      booking: z.boolean().describe("Si es un pedido de reserva nueva."),
    }),
    execute: ({ reason, club, booking }) => {
      const named = clubs.length > 1 ? club?.trim() : undefined
      const found = named ? matchClubs(clubs, named) : []
      const match = found.length === 1 ? found[0] : null
      // On a club's own number, a booking that names no club is that club's,
      // unless another one came up: then the model has to say which.
      if (
        booking &&
        home &&
        !named &&
        clubs.some((c) => c !== home && mentionsClub(clubs, c, thread))
      )
        return {
          error: `No se pasó: falta la sede. Volvé a usar handOff con club: la que eligió el cliente, ${home.name} si no eligió otra.`,
        }
      // The model tends to fill in the first club when the customer named
      // none, so a booking needs one the conversation mentions. Anything else
      // always reaches staff, with the club as written if it can't be placed.
      if (
        booking &&
        clubs.length > 1 &&
        !(home && (!named || match === home) && !lookedEverywhere()) &&
        !(match && mentionsClub(clubs, match, thread))
      )
        return {
          error:
            "No se pasó: el cliente no dijo en qué sede. Decile en cuáles hay lugar a esa hora y preguntale en cuál lo quiere.",
        }
      onHandOff({
        reason: named ? `${match?.name ?? named}: ${reason}` : reason,
        clubId: match?.id ?? (named ? null : (home?.id ?? null)),
      })
      return {
        ok: true,
        tell: "Decile que el equipo del club le va a responder por acá.",
      }
    },
  })
}

export interface CustomerToolContext {
  // The organization's active clubs.
  clubs: readonly ClubPlace[]
  // The club whose own number they wrote to, which they mean by default.
  homeClubId?: string | null
  // The conversation's customer, or every customer with the phone.
  customerIds: readonly string[]
  // What was said so far, by both sides.
  thread: readonly string[]
  now: Date
  // The customer's message being answered.
  message: { id: string; receivedAt: Date }
  onHandOff: (handOff: HandOff) => void
}

export function buildCustomerTools(ctx: CustomerToolContext) {
  const home = ctx.clubs.find((c) => c.id === ctx.homeClubId)
  let lookedEverywhere = false
  return {
    availability: tool({
      description: `Horarios libres para reservar en una fecha, por sede y actividad. Busca en ${home ? home.name : "todas las sedes"}, salvo que le pases otra cosa en club. Usala antes de hablar de disponibilidad.`,
      inputSchema: z.object({
        date: z.string().regex(DATE_RE).describe("YYYY-MM-DD"),
        club: z
          .string()
          .max(200)
          .optional()
          .describe(
            home
              ? `La sede que el cliente nombró. Sin esto, busca en ${home.name}. Para buscar en todas: "${EVERY_CLUB}", si pregunta por todas o por las otras, o si en ${home.name} no hay lugar.`
              : "La sede, solo si el cliente nombró una (por nombre o dirección) o ya venían hablando de ella. Sin esto, busca en todas."
          ),
        activity: z
          .string()
          .optional()
          .describe("El nombre de la actividad, si el cliente la dijo."),
        durationMinutes: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            "Cuánto quiere jugar, si lo dijo o ya venían hablando de una duración: una hora es 60, hora y media 90."
          ),
      }),
      execute: (input) => {
        if (input.club && sameName(input.club, EVERY_CLUB))
          lookedEverywhere = true
        return availability(ctx.clubs, home, input, ctx.now)
      },
    }),
    myBookings: tool({
      description: "Las próximas reservas del cliente, en todas las sedes.",
      inputSchema: z.object({}),
      execute: () => upcomingBookings(ctx.clubs, ctx.customerIds, ctx.now),
    }),
    confirmBooking: answerTool(ctx, "confirm"),
    cancelBooking: answerTool(ctx, "decline"),
    handOff: handOffTool(ctx, () => lookedEverywhere),
  }
}
