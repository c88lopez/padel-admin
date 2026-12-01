import { pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import { oneOf } from "./checks"
import { TENANT_STATUSES } from "@/lib/organizations"
import type { TenantStatus } from "@/lib/organizations"

// Every domain row belongs to exactly one club, and every club to one
// organization (the tenant root). Users reach clubs through their role or
// club_member.
export const club = pgTable(
  "club",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    name: text("name").notNull(),
    // Unique within the organization.
    slug: text("slug").notNull(),
    status: text("status").$type<TenantStatus>().notNull().default("active"),
    // Branding: an ACCENT_COLORS key (src/lib/ui-settings.ts). On the club row
    // rather than in club_settings because the club switcher shows every one of
    // the user's clubs in its color, and club_settings only shows the active
    // club's row (row-level security).
    accent: text("accent").notNull().default("green"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    unique("club_organization_id_slug_unique").on(t.organizationId, t.slug),
    organizationIsolation(),
    oneOf("club_status_check", t.status, TENANT_STATUSES),
  ]
)

export type Club = typeof club.$inferSelect
export type NewClub = typeof club.$inferInsert
