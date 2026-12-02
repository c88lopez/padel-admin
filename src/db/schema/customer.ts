import { pgTable, text, timestamp, date, unique } from "drizzle-orm/pg-core"
import { activity } from "./activity"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { GENDERS } from "@/lib/customers"
import type { Gender } from "@/lib/customers"

export const customer = pgTable(
  "customer",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    birthDate: date("birth_date"),
    gender: text("gender").$type<Gender>().notNull(),
    // The padel level lives in customer_activity_profile.
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [clubIsolation(), oneOf("customer_gender_check", t.gender, GENDERS)]
)

export type Customer = typeof customer.$inferSelect
export type NewCustomer = typeof customer.$inferInsert

// Activity-specific data for a customer (one shared customer list per club).
// Holds e.g. the padel level; activities without levels need no row.
export const customerActivityProfile = pgTable(
  "customer_activity_profile",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customer.id, { onDelete: "cascade" }),
    activityId: text("activity_id")
      .notNull()
      .references(() => activity.id, { onDelete: "cascade" }),
    level: text("level"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [unique().on(t.customerId, t.activityId), clubIsolation()]
)

export type CustomerActivityProfile =
  typeof customerActivityProfile.$inferSelect
