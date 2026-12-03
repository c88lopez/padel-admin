import {
  pgTable,
  text,
  timestamp,
  date,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { GENDERS } from "@/lib/customers"
import type { Gender } from "@/lib/customers"

// The organization's customers, shared by its clubs: the same person plays or
// takes classes in several. Their bookings and sign-ups stay club-scoped.
export const customer = pgTable(
  "customer",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    // Phone digits plus the normalized name identify a customer in the
    // organization (src/lib/person-keys.ts): a family can share one phone.
    // phone_key is NULL for legacy rows saved without digits, which stay apart.
    phoneKey: text("phone_key").generatedAlwaysAs(
      sql`nullif(regexp_replace(phone, '\\D', '', 'g'), '')`
    ),
    nameKey: text("name_key")
      .notNull()
      .generatedAlwaysAs(
        sql`lower(btrim(regexp_replace(full_name, '\\s+', ' ', 'g')))`
      ),
    birthDate: date("birth_date"),
    gender: text("gender").$type<Gender>().notNull(),
    // Levels live in customer_activity_profile.
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    uniqueIndex("customer_organization_id_phone_key_name_key_unique").on(
      t.organizationId,
      t.phoneKey,
      t.nameKey
    ),
    organizationIsolation(),
    oneOf("customer_gender_check", t.gender, GENDERS),
  ]
)

export type Customer = typeof customer.$inferSelect
export type NewCustomer = typeof customer.$inferInsert

// The activities a customer is in, by template key (`padel`, `pilates`), with
// their level there: the same in every club of the organization. Activities
// without levels leave it null.
export const customerActivityProfile = pgTable(
  "customer_activity_profile",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // The customer's organization, for row-level security.
    organizationId: organizationId(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customer.id, { onDelete: "cascade" }),
    templateKey: text("template_key").notNull(),
    level: text("level"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [unique().on(t.customerId, t.templateKey), organizationIsolation()]
)

export type CustomerActivityProfile =
  typeof customerActivityProfile.$inferSelect
