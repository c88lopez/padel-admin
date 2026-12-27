import { date, integer, pgTable, primaryKey } from "drizzle-orm/pg-core"
import { organizationId, organizationIsolation } from "./organization-isolation"

// The assistant's replies and tokens per organization and calendar day, for
// its daily cap (organization_communications.bot_daily_limit) and for
// Comunicaciones → Ajustes to show the day's usage.
export const botUsage = pgTable(
  "bot_usage",
  {
    organizationId: organizationId(),
    day: date("day").notNull(),
    replies: integer("replies").notNull().default(0),
    tokens: integer("tokens").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.day] }),
    organizationIsolation(),
  ]
)
