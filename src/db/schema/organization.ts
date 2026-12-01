import { pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { TENANT_STATUSES } from "@/lib/organizations"
import type { TenantStatus } from "@/lib/organizations"

// The tenant root: one customer. Organizations share nothing, not users, clubs
// or sessions. The request's host picks one by slug
// (`<slug>.<APP_BASE_URL host>`, src/lib/organizations.ts), before anything
// knows the organization, so this table has no row-level security.
export const organization = pgTable(
  "organization",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // Lowercase DNS label (ORGANIZATION_SLUG in src/lib/organizations.ts).
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    status: text("status").$type<TenantStatus>().notNull().default("active"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [oneOf("organization_status_check", t.status, TENANT_STATUSES)]
)

export type Organization = typeof organization.$inferSelect
