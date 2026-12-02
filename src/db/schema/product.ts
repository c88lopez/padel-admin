import { utcNow } from "./timestamps"
import { money } from "./money"
import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import { organizationId, organizationIsolation } from "./organization-isolation"

// The organization's catalog, shared by its clubs. What a club charges and
// holds is in `club_product`.
export const product = pgTable(
  "product",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    // What the club's owner pays, for margins. Optional.
    cost: money("cost"),
    // The default price, used by clubs that don't set their own.
    price: money("price"),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at").default(utcNow).notNull(),
  },
  (t) => [
    uniqueIndex("product_organization_id_name_unique").on(
      t.organizationId,
      sql`lower(btrim(${t.name}))`
    ),
    organizationIsolation(),
  ]
)

export type Product = typeof product.$inferSelect
export type NewProduct = typeof product.$inferInsert
