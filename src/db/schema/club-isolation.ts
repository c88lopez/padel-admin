import { pgPolicy } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

// Row-level security: every club-scoped table has this policy, so a
// transaction only sees and writes the rows of the club in its `app.club_id`
// setting (src/db/tenant.ts), and only when that club belongs to the
// organization in `app.organization_id`: the club table's own policy hides
// other organizations' clubs from the EXISTS. It doesn't depend on the row, so
// Postgres runs it once per query. `app.bypass_rls` is for scripts and tests.
// Migrations also FORCE row-level security, since the app's role owns the
// tables. See drizzle/CLAUDE.md.
const CLUB_ROW_CHECK = sql`(club_id = current_setting('app.club_id', true) AND EXISTS (SELECT 1 FROM club c WHERE c.id = current_setting('app.club_id', true))) OR current_setting('app.bypass_rls', true) = 'on'`

export function clubIsolation() {
  return pgPolicy("club_isolation", {
    for: "all",
    using: CLUB_ROW_CHECK,
    withCheck: CLUB_ROW_CHECK,
  })
}
