import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { PAYMENT_STATUSES } from "@/lib/reservations"
import type { PaymentStatus } from "@/lib/reservations"
import { timeOfDay } from "./time-of-day"
import {
  pgTable,
  text,
  timestamp,
  integer,
  date,
  index,
} from "drizzle-orm/pg-core"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { customer } from "./customer"
import { user } from "./auth"
import { space } from "./space"

export const reservation = pgTable(
  "reservation",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    spaceId: text("space_id")
      .notNull()
      .references(() => space.id, { onDelete: "restrict" }),
    // Display snapshot of who the booking is for (free text, as typed).
    customerName: text("customer_name").notNull(),
    // The matching customer, when the name identifies exactly one.
    customerId: text("customer_id").references(() => customer.id, {
      onDelete: "set null",
    }),
    // Display snapshot of who booked it, kept for when the user is deleted.
    bookedBy: text("booked_by").notNull(),
    bookedByUserId: text("booked_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    date: date("date").notNull(),
    startTime: timeOfDay("start_time").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    paymentStatus: text("payment_status").$type<PaymentStatus>().notNull(),
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    index("reservation_club_customer_idx").on(t.clubId, t.customerId),
    clubIsolation(),
    oneOf(
      "reservation_payment_status_check",
      t.paymentStatus,
      PAYMENT_STATUSES
    ),
  ]
)

export type Reservation = typeof reservation.$inferSelect
export type NewReservation = typeof reservation.$inferInsert
