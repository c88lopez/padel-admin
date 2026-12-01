import {
  addDays,
  differenceInYears,
  format,
  parseISO,
  subYears,
} from "date-fns"
import { z } from "zod"

// Birth dates of customers and coaches, stored as "YYYY-MM-DD". Ages are
// always computed from them, never stored.

export const EARLIEST_BIRTH_YEAR = 1900

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const isoDay = (date: Date) => format(date, "yyyy-MM-dd")

/** Whole years from `birthDate` to `today`. */
export function ageOn(birthDate: string, today: Date): number {
  return differenceInYears(today, parseISO(birthDate))
}

/** A real calendar date from 1900 up to `today`. */
export function isValidBirthDate(value: string, today: Date): boolean {
  if (!ISO_DATE.test(value)) return false
  const date = parseISO(value)
  // parseISO rolls impossible dates over (2023-02-30), so compare back.
  if (Number.isNaN(date.getTime()) || isoDay(date) !== value) return false
  return date.getFullYear() >= EARLIEST_BIRTH_YEAR && value <= isoDay(today)
}

/**
 * The birth dates, both inclusive, of people aged `minAge` to `maxAge` on
 * `today`. An omitted age leaves that end open.
 */
export function birthDateRange(
  today: Date,
  minAge?: number,
  maxAge?: number
): { earliest?: string; latest?: string } {
  return {
    earliest:
      maxAge == null
        ? undefined
        : isoDay(addDays(subYears(today, maxAge + 1), 1)),
    latest: minAge == null ? undefined : isoDay(subYears(today, minAge)),
  }
}

/** Server-side input: a valid birth date, or null/omitted for none. */
export const birthDateInput = z
  .string()
  .refine((value) => isValidBirthDate(value, new Date()), {
    message: "La fecha de nacimiento no es válida",
  })
  .nullish()
