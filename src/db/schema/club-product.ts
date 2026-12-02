import { utcNow } from "./timestamps"
import { money } from "./money"
import {
  pgTable,
  text,
  timestamp,
  integer,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { product } from "./product"

// A catalog product a club carries: its own price, stock and threshold.
export const clubProduct = pgTable(
  "club_product",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // NO ACTION, not RESTRICT: deleting an organization cascades to its clubs'
    // rows and its products in one statement, and NO ACTION checks only at the
    // end of it. It still blocks deleting a product a club carries.
    productId: text("product_id")
      .notNull()
      .references(() => product.id),
    // The club's price override. NULL means the product's default price.
    price: money("price"),
    stock: integer("stock").notNull().default(0),
    // Per-item low-stock threshold: items at or below this are flagged.
    lowStockThreshold: integer("low_stock_threshold").notNull().default(10),
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  (t) => [
    uniqueIndex("club_product_club_id_product_id_unique").on(
      t.clubId,
      t.productId
    ),
    clubIsolation(),
  ]
)

export type ClubProduct = typeof clubProduct.$inferSelect
export type NewClubProduct = typeof clubProduct.$inferInsert
