import { check } from "drizzle-orm/pg-core"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

const literal = (value: string) => `'${value.replaceAll("'", "''")}'`

// A CHECK that keeps a text column within a code-defined list, so the list in
// src/lib stays the single source of truth. Changing the list needs a
// migration (bun run db:generate picks it up).
export const oneOf = (
  name: string,
  column: AnyPgColumn,
  values: readonly string[]
) => check(name, sql`${column} IN (${sql.raw(values.map(literal).join(", "))})`)
