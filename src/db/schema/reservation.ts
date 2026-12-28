import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { PAYMENT_STATUSES } from "@/lib/reservations"
import type { PaymentStatus } from "@/lib/reservations"
import { CONFIRMATION_STATUSES } from "@/lib/reservation-confirmation"
import type { ConfirmationStatus } from "@/lib/reservation-confirmation"
import { timeOfDay } from "./time-of-day"
import {
  pgTable,
  text,
  timestamp,
  integer,
  date,
  index,
  unique,
} from "drizzle-orm/pg-core"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { customer } from "./customer"
import { user } from "./auth"
import { reservationSeries } from "./reservation-series"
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
    // The series the booking belongs to (null = a one-off booking), and the
    // date the rule gave it: its identity in the series, kept when the booking
    // alone is moved to another day.
    seriesId: text("series_id").references(() => reservationSeries.id, {
      onDelete: "set null",
    }),
    seriesDate: date("series_date"),
    // Whether the customer said they're coming: null until they're asked.
    // Moving the booking to another date, time or customer clears it.
    confirmationStatus: text("confirmation_status").$type<ConfirmationStatus>(),
    confirmationRequestedAt: timestamp("confirmation_requested_at"),
    // The button's label or the customer's words, and the communications
    // service's id of that message.
    confirmationResponse: text("confirmation_response"),
    confirmationRespondedAt: timestamp("confirmation_responded_at"),
    confirmationMessageId: text("confirmation_message_id"),
    // The customer's message the assistant booked it for, so one message
    // books once. Null when staff booked it.
    sourceMessageId: text("source_message_id").unique(),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  // One booking per series date, so concurrent fills can't double up.
  (t) => [
    unique("reservation_series_date_unique").on(t.seriesId, t.seriesDate),
    index("reservation_club_customer_idx").on(t.clubId, t.customerId),
    clubIsolation(),
    oneOf(
      "reservation_payment_status_check",
      t.paymentStatus,
      PAYMENT_STATUSES
    ),
    oneOf(
      "reservation_confirmation_status_check",
      t.confirmationStatus,
      CONFIRMATION_STATUSES
    ),
  ]
)

export type Reservation = typeof reservation.$inferSelect
export type NewReservation = typeof reservation.$inferInsert
