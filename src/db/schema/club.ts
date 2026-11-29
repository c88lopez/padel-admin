import { pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { utcNow } from "./timestamps"

// Tenant root. Every domain row belongs to exactly one club. Users belong to
// clubs through club_member.
export const club = pgTable("club", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  status: text("status").notNull().default("active"),
  // Branding: an ACCENT_COLORS key (src/lib/ui-settings.ts). On the club row
  // rather than in club_settings because the club switcher shows every one of
  // the user's clubs in its color, and club_settings only shows the active
  // club's row (row-level security).
  accent: text("accent").notNull().default("green"),
  createdAt: timestamp("created_at").default(utcNow).notNull(),
})

export type Club = typeof club.$inferSelect
export type NewClub = typeof club.$inferInsert
