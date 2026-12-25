/**
 * Shared, dependency-free reservation settings: opening hours + booking rules.
 * This is the single source of truth for the *shape* and defaults; the values
 * live per-club in the database (see reservation-settings.server.ts). Imported
 * by both client (settings UI, timeline) and server (rule enforcement), so it
 * must stay free of React and the DB driver.
 */

import {
  calendarDaysBetween,
  todayInZone,
  zonedWallTimeToUtcMs,
} from "@/lib/tz"
import { AppError } from "@/lib/errors"

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun"

export interface DayHours {
  open: string
  close: string
  closed: boolean
}

export interface ReservationSettingsData {
  timezone: string
  hours: Record<Weekday, DayHours>
  slotDuration: number
  defaultBookingLength: number
  minAdvanceHours: number
  maxAdvanceDays: number
  cancellationCutoffHours: number
}

export const WEEKDAYS: { key: Weekday; label: string }[] = [
  { key: "mon", label: "Lunes" },
  { key: "tue", label: "Martes" },
  { key: "wed", label: "Miércoles" },
  { key: "thu", label: "Jueves" },
  { key: "fri", label: "Viernes" },
  { key: "sat", label: "Sábado" },
  { key: "sun", label: "Domingo" },
]

export const SLOT_DURATIONS = [30, 60, 90] as const

// JS Date.getDay() (0 = Sunday) → our weekday keys.
const DAY_INDEX_TO_KEY: Weekday[] = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
]

export function defaultHours(): Record<Weekday, DayHours> {
  return Object.fromEntries(
    WEEKDAYS.map((d) => [
      d.key,
      { open: "08:00", close: "23:00", closed: d.key === "sun" },
    ])
  ) as Record<Weekday, DayHours>
}

export const DEFAULT_RESERVATION_SETTINGS: ReservationSettingsData = {
  timezone: "America/Argentina/Buenos_Aires",
  hours: defaultHours(),
  slotDuration: 60,
  defaultBookingLength: 90,
  minAdvanceHours: 1,
  maxAdvanceDays: 30,
  cancellationCutoffHours: 24,
}

/** Weekday key for a "YYYY-MM-DD" calendar date. */
export function weekdayKey(date: string): Weekday {
  const [y, m, d] = date.split("-").map(Number)
  return DAY_INDEX_TO_KEY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

/** The Spanish weekday of a "YYYY-MM-DD" date: "Miércoles". */
export function weekdayLabel(date: string): string {
  const key = weekdayKey(date)
  return WEEKDAYS.find((d) => d.key === key)?.label ?? ""
}

/** Hours for "today" in the viewer's locale (used by the timeline). */
export function todayHours(settings: {
  hours: Record<Weekday, DayHours>
}): DayHours {
  return settings.hours[DAY_INDEX_TO_KEY[new Date().getDay()]]
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + m
}

// --- Booking rule validation (pure) ---

export type BookingRuleError =
  | { code: "CLOSED" }
  | { code: "OUTSIDE_HOURS"; open: string; close: string }
  | { code: "TOO_SOON"; minAdvanceHours: number }
  | { code: "TOO_FAR"; maxAdvanceDays: number }

export interface BookingWindowInput {
  date: string
  startTime: string
  durationMinutes: number
}

/** Checks a booking against the club's opening hours on its date. */
export function validateOpeningHours(
  settings: ReservationSettingsData,
  booking: BookingWindowInput
): BookingRuleError | null {
  const day = settings.hours[weekdayKey(booking.date)]
  if (day.closed) return { code: "CLOSED" }

  const start = toMinutes(booking.startTime)
  const end = start + booking.durationMinutes
  if (start < toMinutes(day.open) || end > toMinutes(day.close)) {
    return { code: "OUTSIDE_HOURS", open: day.open, close: day.close }
  }
  return null
}

/** The dates on which a booking at that time falls outside opening hours. */
export function datesOutsideHours(
  settings: ReservationSettingsData,
  dates: string[],
  slot: { startTime: string; durationMinutes: number }
): string[] {
  return dates.filter(
    (date) => validateOpeningHours(settings, { ...slot, date }) !== null
  )
}

/** Checks how far ahead a booking is made (at least minAdvanceHours, at most maxAdvanceDays). */
export function validateAdvanceWindow(
  settings: ReservationSettingsData,
  booking: { date: string; startTime: string },
  now: Date = new Date()
): BookingRuleError | null {
  const startMs = zonedWallTimeToUtcMs(
    booking.date,
    booking.startTime,
    settings.timezone
  )
  const hoursUntilStart = (startMs - now.getTime()) / 3_600_000
  if (hoursUntilStart < settings.minAdvanceHours) {
    return { code: "TOO_SOON", minAdvanceHours: settings.minAdvanceHours }
  }

  const today = todayInZone(settings.timezone, now)
  if (calendarDaysBetween(today, booking.date) > settings.maxAdvanceDays) {
    return { code: "TOO_FAR", maxAdvanceDays: settings.maxAdvanceDays }
  }
  return null
}

/**
 * Validates a booking against opening hours and the advance window. Returns the
 * first violation found, or null when the booking is allowed.
 */
export function validateBookingWindow(
  settings: ReservationSettingsData,
  booking: BookingWindowInput,
  now: Date = new Date()
): BookingRuleError | null {
  return (
    validateOpeningHours(settings, booking) ??
    validateAdvanceWindow(settings, booking, now)
  )
}

export type CancellationRuleError = {
  code: "CUTOFF_PASSED"
  cancellationCutoffHours: number
}

/**
 * Blocks cancelling a *future* booking that starts within the cutoff window.
 * Past bookings (already started) are always cancellable so staff can clean up.
 */
export function validateCancellation(
  settings: ReservationSettingsData,
  booking: { date: string; startTime: string },
  now: Date = new Date()
): CancellationRuleError | null {
  if (settings.cancellationCutoffHours <= 0) return null
  const startMs = zonedWallTimeToUtcMs(
    booking.date,
    booking.startTime,
    settings.timezone
  )
  const hoursUntilStart = (startMs - now.getTime()) / 3_600_000
  if (
    hoursUntilStart > 0 &&
    hoursUntilStart < settings.cancellationCutoffHours
  ) {
    return {
      code: "CUTOFF_PASSED",
      cancellationCutoffHours: settings.cancellationCutoffHours,
    }
  }
  return null
}

/** Maps a rule violation to a coded AppError (thrown by server fns). */
export function bookingRuleError(
  error: BookingRuleError | CancellationRuleError
): AppError {
  switch (error.code) {
    case "CLOSED":
      return new AppError(
        "errors.booking.closed",
        "El club está cerrado ese día. Elige otra fecha."
      )
    case "OUTSIDE_HOURS":
      return new AppError(
        "errors.booking.outsideHours",
        `Esa hora está fuera del horario de apertura (${error.open}–${error.close}).`
      )
    case "TOO_SOON":
      return new AppError(
        "errors.booking.tooSoon",
        `Las reservas deben hacerse con al menos ${error.minAdvanceHours}h de antelación.`
      )
    case "TOO_FAR":
      return new AppError(
        "errors.booking.tooFar",
        `Las reservas no pueden hacerse con más de ${error.maxAdvanceDays} días de antelación.`
      )
    case "CUTOFF_PASSED":
      return new AppError(
        "errors.booking.cutoffPassed",
        `Esta reserva ya no se puede cancelar (dentro de ${error.cancellationCutoffHours}h del inicio).`
      )
  }
}
