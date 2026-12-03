import { check, date, integer, text } from "drizzle-orm/pg-core"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import type {
  Frequency,
  MonthlyBy,
  Weekday as IsoWeekday,
} from "@/lib/recurrence"

// The rule columns every series table has (see src/lib/recurrence.ts), so
// class and reservation series can't drift apart.
export function recurrenceColumns() {
  return {
    frequency: text("frequency").$type<Frequency>().notNull(),
    repeatInterval: integer("repeat_interval").notNull().default(1),
    // ISO weekdays (1 = Monday), weekly rules only.
    weekdays: integer("weekdays")
      .array()
      .$type<IsoWeekday[]>()
      .notNull()
      .default(sql`'{}'`),
    monthlyBy: text("monthly_by").$type<MonthlyBy>(),
    startDate: date("start_date").notNull(),
    // At most one of until/occurrence_count; both null = never ends.
    until: date("until"),
    occurrenceCount: integer("occurrence_count"),
    // Rule dates without an occurrence (deleted on their own or skipped over
    // a conflict), so filling ahead doesn't bring them back.
    exdates: date("exdates")
      .array()
      .notNull()
      .default(sql`'{}'`),
    // Occurrences exist up to this date.
    generatedUntil: date("generated_until").notNull(),
  }
}

interface RecurrenceColumnRefs {
  frequency: AnyPgColumn
  repeatInterval: AnyPgColumn
  weekdays: AnyPgColumn
  monthlyBy: AnyPgColumn
  until: AnyPgColumn
  occurrenceCount: AnyPgColumn
}

// The rule's check constraints, named after the table.
export function recurrenceChecks(table: string, t: RecurrenceColumnRefs) {
  return [
    check(
      `${table}_frequency_check`,
      sql`${t.frequency} IN ('daily', 'weekly', 'monthly', 'yearly')`
    ),
    check(`${table}_repeat_interval_check`, sql`${t.repeatInterval} >= 1`),
    check(
      `${table}_monthly_by_check`,
      sql`${t.monthlyBy} IN ('day_of_month', 'weekday_of_month', 'last_weekday_of_month')`
    ),
    check(
      `${table}_weekdays_check`,
      sql`${t.weekdays} <@ ARRAY[1, 2, 3, 4, 5, 6, 7]`
    ),
    check(
      `${table}_end_check`,
      sql`${t.until} IS NULL OR ${t.occurrenceCount} IS NULL`
    ),
    check(
      `${table}_occurrence_count_check`,
      sql`${t.occurrenceCount} IS NULL OR ${t.occurrenceCount} >= 1`
    ),
  ]
}
