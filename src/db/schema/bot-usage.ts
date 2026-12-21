import { date, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"

// The assistant's replies and tokens per club and day (the club's calendar
// day), for its daily cap (club_communications.bot_daily_limit) and for
// Comunicaciones → Ajustes to show the day's usage.
export const botUsage = pgTable(
  "bot_usage",
  {
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    replies: integer("replies").notNull().default(0),
    tokens: integer("tokens").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.clubId, t.day] }), clubIsolation()]
)
