import {
  boolean,
  check,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { BOT_DAILY_LIMIT, REMINDER_HOURS } from "@/lib/communications"

// The organization's WhatsApp communications: the module's switch and the FAQ
// the assistant uses in every club. One row per organization, defaults until
// its first save (src/lib/communications.ts).
export const organizationCommunications = pgTable(
  "organization_communications",
  {
    organizationId: organizationId().primaryKey(),
    enabled: boolean("enabled").notNull().default(false),
    faq: text("faq").notNull().default(""),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  () => [organizationIsolation()]
)

// A club's side: its own switch, assistant, FAQ and reservation reminders.
// One row per club, defaults until its first save.
export const clubCommunications = pgTable(
  "club_communications",
  {
    clubId: text("club_id")
      .primaryKey()
      .references(() => club.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    botEnabled: boolean("bot_enabled").notNull().default(true),
    faq: text("faq").notNull().default(""),
    remindersEnabled: boolean("reminders_enabled").notNull().default(true),
    reminderHoursBefore: integer("reminder_hours_before")
      .notNull()
      .default(REMINDER_HOURS.default),
    botDailyLimit: integer("bot_daily_limit")
      .notNull()
      .default(BOT_DAILY_LIMIT.default),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    clubIsolation(),
    check(
      "club_communications_reminder_hours_check",
      sql`${t.reminderHoursBefore} BETWEEN ${sql.raw(String(REMINDER_HOURS.min))} AND ${sql.raw(String(REMINDER_HOURS.max))}`
    ),
    check(
      "club_communications_bot_daily_limit_check",
      sql`${t.botDailyLimit} BETWEEN ${sql.raw(String(BOT_DAILY_LIMIT.min))} AND ${sql.raw(String(BOT_DAILY_LIMIT.max))}`
    ),
  ]
)

export type ClubCommunicationsRow = typeof clubCommunications.$inferSelect
