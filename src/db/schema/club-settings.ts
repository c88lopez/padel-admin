import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core"
import type { NotificationSettings } from "@/lib/app-settings"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { utcNow } from "./timestamps"

// Per-club app settings: the club's profile, notification preferences,
// security policy and how long sales stay editable (src/lib/app-settings.ts). One row per club (club_id is the
// PK); a club without a row uses the defaults until its first save.
export const clubSettings = pgTable(
  "club_settings",
  {
    clubId: text("club_id")
      .primaryKey()
      .references(() => club.id, { onDelete: "cascade" }),
    address: text("address").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    timeFormat: text("time_format").notNull().default("24h"),
    weekStart: text("week_start").notNull().default("monday"),
    notifications: jsonb("notifications")
      .notNull()
      .$type<NotificationSettings>(),
    defaultRole: text("default_role").notNull().default("Front Desk"),
    passwordMinLength: integer("password_min_length").notNull().default(8),
    passwordRequireUppercase: boolean("password_require_uppercase")
      .notNull()
      .default(true),
    passwordRequireNumber: boolean("password_require_number")
      .notNull()
      .default(true),
    passwordRequireSymbol: boolean("password_require_symbol")
      .notNull()
      .default(false),
    passwordExpiryDays: integer("password_expiry_days").notNull().default(90),
    sessionTimeoutMinutes: integer("session_timeout_minutes")
      .notNull()
      .default(30),
    saleEditWindowHours: integer("sale_edit_window_hours")
      .notNull()
      .default(24),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  () => [clubIsolation()]
)

export type ClubSettings = typeof clubSettings.$inferSelect
