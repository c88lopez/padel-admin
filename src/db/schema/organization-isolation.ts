import { pgPolicy, text } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { organization } from "./organization"

// Row-level security for identity and organization-wide tables: a transaction
// only sees and writes the rows of the organization in its
// `app.organization_id` setting (src/db/tenant.ts). See drizzle/CLAUDE.md.
const ORGANIZATION_ROW_CHECK = sql`organization_id = current_setting('app.organization_id', true) OR current_setting('app.bypass_rls', true) = 'on'`

export function organizationIsolation() {
  return pgPolicy("organization_isolation", {
    for: "all",
    using: ORGANIZATION_ROW_CHECK,
    withCheck: ORGANIZATION_ROW_CHECK,
  })
}

/**
 * The `organization_id` column. It defaults to the scoped organization, so
 * inserts that don't name one (Better Auth's sign-up, sessions and accounts)
 * land in the request's organization. The `nullif` matters: a pooled
 * connection that has run a transaction-local `set_config` reads the setting
 * back as '' rather than NULL, and '' would pass the policy's check against an
 * equally empty setting. NULL fails the NOT NULL instead.
 */
export function organizationId() {
  return text("organization_id")
    .notNull()
    .default(sql`nullif(current_setting('app.organization_id', true), '')`)
    .references(() => organization.id, { onDelete: "cascade" })
}
