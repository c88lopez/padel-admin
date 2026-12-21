import { tool } from "ai"
import { and, asc, eq, gte, inArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { reservation, space } from "@/db/schema"
import { freeStartTimes } from "@/lib/assistant"
import { listActivityRecords } from "@/lib/activities.server"
import { bookingDurations } from "@/lib/activities/config"
import { spaceDisplayName } from "@/lib/activities/spaces"
import {
  activityDisplayName,
  activityProvides,
} from "@/lib/activities/templates"
import { timeToMin } from "@/lib/reservation-overlap"
import { weekdayKey, weekdayLabel } from "@/lib/reservation-settings"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { listSpaceRecords, occupiedSlots } from "@/lib/spaces.server"
import { calendarDaysBetween, nowInZone, todayInZone } from "@/lib/tz"

// The customer assistant's tools (none of the staff ones): read-only, about
// one club and the conversation's own customers, plus handing off to staff.
// They run inside the club's scope (customer-assistant.server.ts), so they
// read its rows only. Answers are data for the model, in Spanish.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Free times on a date, per activity with bookings. */
async function availability(
  clubId: string,
  input: { date: string; activity?: string; durationMinutes?: number },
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
  const wanted = input.activity?.trim().toLowerCase()
  const chosen = activities.filter(
    (a) => !wanted || activityDisplayName(a).toLowerCase() === wanted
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

/** The customers' upcoming bookings in the club. */
async function upcomingBookings(
  clubId: string,
  customerIds: readonly string[],
  now: Date
) {
  if (customerIds.length === 0)
    return { error: "No sabemos quién es: no hay reservas para mostrar." }
  const { timezone } = await getReservationSettingsRecord(clubId)
  const rows = await db
    .select({
      date: reservation.date,
      startTime: reservation.startTime,
      durationMinutes: reservation.durationMinutes,
      customerName: reservation.customerName,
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
    .limit(10)
  return {
    bookings: rows.map((r) => ({
      date: r.date,
      weekday: weekdayLabel(r.date),
      time: r.startTime,
      durationMinutes: r.durationMinutes,
      space: spaceDisplayName({ name: r.spaceName, type: r.spaceType }),
      name: r.customerName,
    })),
  }
}

const handOffTool = (onHandOff: (reason: string) => void) =>
  tool({
    description:
      "Pasa la conversación al equipo del club: cuando piden una persona, reservar, cancelar o cambiar algo, es un reclamo, o no sabés la respuesta.",
    inputSchema: z.object({
      reason: z
        .string()
        .max(200)
        .describe(
          "Para el club: qué quiere el cliente, con día, hora y duración si es una reserva."
        ),
    }),
    execute: ({ reason }) => {
      onHandOff(reason)
      return {
        ok: true,
        tell: "Decile que el equipo del club le va a responder por acá.",
      }
    },
  })

export interface ClubToolContext {
  clubId: string
  // The conversation's customer, or every customer with the phone.
  customerIds: readonly string[]
  now: Date
  onHandOff: (reason: string) => void
}

/** Tools for a conversation whose club is known. */
export function buildCustomerTools(ctx: ClubToolContext) {
  return {
    availability: tool({
      description:
        "Horarios libres para reservar en una fecha, por actividad. Usala antes de hablar de disponibilidad.",
      inputSchema: z.object({
        date: z.string().regex(DATE_RE).describe("YYYY-MM-DD"),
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
            "Cuánto quiere jugar, si lo dijo: una hora es 60, hora y media 90."
          ),
      }),
      execute: (input) => availability(ctx.clubId, input, ctx.now),
    }),
    myBookings: tool({
      description: "Las próximas reservas del cliente en el club.",
      inputSchema: z.object({}),
      execute: () => upcomingBookings(ctx.clubId, ctx.customerIds, ctx.now),
    }),
    handOff: handOffTool(ctx.onHandOff),
  }
}

export interface ChooseClubContext {
  clubs: readonly { id: string; name: string }[]
  onChooseClub: (clubId: string) => Promise<void>
  onHandOff: (reason: string) => void
}

/** Tools for a shared number whose club isn't known: find it out. */
export function buildChooseClubTools(ctx: ChooseClubContext) {
  return {
    chooseClub: tool({
      description: "Guarda la sede por la que escribe el cliente.",
      inputSchema: z.object({
        club: z.string().describe("El nombre de la sede, tal como figura."),
      }),
      execute: async ({ club }) => {
        const wanted = club.trim().toLowerCase()
        const found = ctx.clubs.find(
          (c) => c.name.trim().toLowerCase() === wanted
        )
        if (!found)
          return {
            error: `No hay una sede con ese nombre. Las sedes: ${ctx.clubs.map((c) => c.name).join(", ")}.`,
          }
        await ctx.onChooseClub(found.id)
        return {
          ok: true,
          tell: `Listo: ${found.name}. Preguntale en qué lo podés ayudar.`,
        }
      },
    }),
    handOff: handOffTool(ctx.onHandOff),
  }
}
