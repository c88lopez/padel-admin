import {
  boolean,
  check,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import {
  BOT_DAILY_LIMIT,
  PHONE_COUNTRY_CODES,
  REMINDER_HOURS,
  SENDER_MODES,
} from "@/lib/communications"
import type { PhoneCountry, SenderMode } from "@/lib/communications"

// The organization's WhatsApp communications: the module's switch and the FAQ
// the assistant uses in every club. One row per organization, defaults until
// its first save (src/lib/communications.ts).
export const organizationCommunications = pgTable(
  "organization_communications",
  {
    organizationId: organizationId().primaryKey(),
    enabled: boolean("enabled").notNull().default(false),
    faq: text("faq").notNull().default(""),
    // How phones saved without a country code are read (ISO 3166 code).
    defaultCountry: text("default_country")
      .$type<PhoneCountry>()
      .notNull()
      .default("AR"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    organizationIsolation(),
    oneOf(
      "organization_communications_default_country_check",
      t.defaultCountry,
      PHONE_COUNTRY_CODES
    ),
  ]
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
    senderMode: text("sender_mode")
      .$type<SenderMode>()
      .notNull()
      .default("organization"),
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
    oneOf("club_communications_sender_mode_check", t.senderMode, SENDER_MODES),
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

// The organization's WhatsApp numbers, provisioned by the app's owners through
// the platform API, which also registers them in the communications service
// (the row's id is the service's sender id). A number with no club is the
// organization's shared one; one with a club is that club's own. Organization
// scoped like conversations will be: club_id is data, not the tenant key.
export const whatsappSender = pgTable(
  "whatsapp_sender",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    clubId: text("club_id").references(() => club.id, { onDelete: "cascade" }),
    // Meta's ids: the number's, and its WhatsApp Business Account's, which
    // owns the templates.
    phoneNumberId: text("phone_number_id").notNull(),
    wabaId: text("waba_id").notNull(),
    displayPhone: text("display_phone").notNull(),
    label: text("label").notNull().default(""),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    uniqueIndex("whatsapp_sender_phone_number_id_unique").on(t.phoneNumberId),
    // One shared number per organization, one own number per club.
    uniqueIndex("whatsapp_sender_organization_shared_unique")
      .on(t.organizationId)
      .where(sql`${t.clubId} IS NULL`),
    uniqueIndex("whatsapp_sender_club_id_unique").on(t.clubId),
    organizationIsolation(),
  ]
)

export type WhatsappSender = typeof whatsappSender.$inferSelect
