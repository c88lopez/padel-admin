import { utcNow } from "./timestamps"
import { timeOfDay } from "./time-of-day"
import { pgTable, text, timestamp, integer, index } from "drizzle-orm/pg-core"
import { activity } from "./activity"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { coach } from "./coach"
import { recurrenceChecks, recurrenceColumns } from "./recurrence"
import { space } from "./space"

// A recurring class: the rule (see src/lib/recurrence.ts) and the fields its
// classes share. Each occurrence is a normal coach_class row, created up to
// generated_until.
export const classSeries = pgTable(
  "class_series",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    // NO ACTION, like coach_class.activity_id.
    activityId: text("activity_id")
      .notNull()
      .references(() => activity.id),
    coachId: text("coach_id").references(() => coach.id, {
      onDelete: "set null",
    }),
    spaceId: text("space_id")
      .notNull()
      .references(() => space.id, { onDelete: "restrict" }),
    startTime: timeOfDay("start_time").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    capacity: integer("capacity"),
    ...recurrenceColumns(),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    index("class_series_club_idx").on(t.clubId),
    clubIsolation(),
    ...recurrenceChecks("class_series", t),
  ]
)

export type ClassSeries = typeof classSeries.$inferSelect
export type NewClassSeries = typeof classSeries.$inferInsert
