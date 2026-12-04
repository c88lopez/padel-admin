import { utcNow } from "./timestamps"
import { timeOfDay } from "./time-of-day"
import { pgTable, text, timestamp, integer, index } from "drizzle-orm/pg-core"
import { user } from "./auth"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { customer } from "./customer"
import { recurrenceChecks, recurrenceColumns } from "./recurrence"
import { space } from "./space"

// A recurring booking (a "turno fijo"): the rule (see src/lib/recurrence.ts)
// and the fields its bookings share. Each occurrence is a normal reservation
// row, created up to generated_until; payment stays per occurrence.
export const reservationSeries = pgTable(
  "reservation_series",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => space.id, { onDelete: "restrict" }),
    // As on reservation: the typed name, and the customer it identifies.
    customerName: text("customer_name").notNull(),
    customerId: text("customer_id").references(() => customer.id, {
      onDelete: "set null",
    }),
    bookedBy: text("booked_by").notNull(),
    bookedByUserId: text("booked_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    startTime: timeOfDay("start_time").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    ...recurrenceColumns(),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    index("reservation_series_club_idx").on(t.clubId),
    clubIsolation(),
    ...recurrenceChecks("reservation_series", t),
  ]
)

export type ReservationSeries = typeof reservationSeries.$inferSelect
export type NewReservationSeries = typeof reservationSeries.$inferInsert
