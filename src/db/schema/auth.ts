import {
  pgTable,
  text,
  timestamp,
  boolean,
  unique,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { customer } from "./customer"
import { coach } from "./coach"
import {
  COACH_LINK_ROLES,
  PLAYER_ROLE,
  USER_ROLES,
  USER_STATUSES,
} from "@/lib/users"
import type { UserRole, UserStatus } from "@/lib/users"

// Better Auth core tables. These match the schema Better Auth's drizzle adapter
// expects for email/password auth, plus organization_id: every identity row
// belongs to one organization, and the column's default fills it in from the
// request's scope, so Better Auth's own inserts need no changes. A user belongs
// to one organization; the same email can exist in another as an unrelated
// account.

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    name: text("name").notNull(),
    // Unique within the organization.
    email: text("email").notNull(),
    emailVerified: boolean("email_verified")
      .$defaultFn(() => false)
      .notNull(),
    image: text("image"),
    // App-specific fields (declared as Better Auth additionalFields in auth.ts).
    role: text("role").$type<UserRole>().notNull().default("Front Desk"),
    status: text("status").$type<UserStatus>().notNull().default("active"),
    // A Player's customer: the login belongs to that person. One login per
    // customer. Deleting the customer keeps the login, unlinked, for an admin
    // to link again or delete.
    customerId: text("customer_id").references(() => customer.id, {
      onDelete: "set null",
    }),
    // The coach the login belongs to, optional, for a Coach or an Admin who
    // also coaches (COACH_LINK_ROLES). One login per coach. Deleting the coach
    // keeps the login, unlinked.
    coachId: text("coach_id").references(() => coach.id, {
      onDelete: "set null",
    }),
    // UI preferences (src/lib/ui-settings.ts). Per user, not per club: they
    // follow the person across their clubs.
    theme: text("theme").notNull().default("light"),
    fontSize: text("font_size").notNull().default("md"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    unique("user_organization_id_email_unique").on(t.organizationId, t.email),
    organizationIsolation(),
    oneOf("user_role_check", t.role, USER_ROLES),
    oneOf("user_status_check", t.status, USER_STATUSES),
    uniqueIndex("user_customer_id_unique").on(t.customerId),
    check(
      "user_customer_id_player_check",
      sql`${t.customerId} IS NULL OR ${t.role} = ${sql.raw(`'${PLAYER_ROLE}'`)}`
    ),
    uniqueIndex("user_coach_id_unique").on(t.coachId),
    check(
      "user_coach_id_coach_check",
      sql`${t.coachId} IS NULL OR ${t.role} IN (${sql.raw(COACH_LINK_ROLES.map((r) => `'${r}'`).join(", "))})`
    ),
  ]
)

export type User = typeof user.$inferSelect

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  () => [organizationIsolation()]
)

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  () => [organizationIsolation()]
)

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    organizationId: organizationId(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").default(utcNow),
    updatedAt: timestamp("updated_at").$defaultFn(() => new Date()),
  },
  () => [organizationIsolation()]
)
