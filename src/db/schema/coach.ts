import {
  date,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"

// The organization's coaches, shared by its clubs: the same person teaches in
// several. Their classes stay club-scoped (`coach_class`).
export const coach = pgTable(
  "coach",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    // The phone's digits, which identify the coach in the organization
    // (phoneKey in src/lib/person-keys.ts). NULL for legacy rows saved without
    // any, which stay apart.
    phoneKey: text("phone_key").generatedAlwaysAs(
      sql`nullif(regexp_replace(phone, '\\D', '', 'g'), '')`
    ),
    birthDate: date("birth_date"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    uniqueIndex("coach_organization_id_phone_key_unique").on(
      t.organizationId,
      t.phoneKey
    ),
    organizationIsolation(),
  ]
)

export type Coach = typeof coach.$inferSelect
export type NewCoach = typeof coach.$inferInsert

// The activities a coach can teach, by template key (`padel`, `pilates`):
// each club has its own `activity` rows, so their ids mean nothing in another
// club. A class's coach must teach its activity's template.
export const coachActivity = pgTable(
  "coach_activity",
  {
    coachId: text("coach_id")
      .notNull()
      .references(() => coach.id, { onDelete: "cascade" }),
    templateKey: text("template_key").notNull(),
    // The coach's organization, for row-level security.
    organizationId: organizationId(),
  },
  (t) => [
    primaryKey({ columns: [t.coachId, t.templateKey] }),
    organizationIsolation(),
  ]
)

export type CoachActivity = typeof coachActivity.$inferSelect
