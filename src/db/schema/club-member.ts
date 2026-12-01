import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core"
import { user } from "./auth"
import { club } from "./club"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"

// The clubs a user belongs to. Every user has at least one. The earliest
// membership (created_at, then club_id) is the user's default club, the one they
// act within until they switch. Scoped to the organization, not the club: it's
// read to find a request's club, before one is known.
export const clubMember = pgTable(
  "club_member",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    organizationId: organizationId(),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.clubId] }),
    organizationIsolation(),
  ]
)

export type ClubMember = typeof clubMember.$inferSelect
