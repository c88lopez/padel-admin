import { utcNow } from "./timestamps"
import { money } from "./money"
import { pgTable, text, timestamp, integer, date } from "drizzle-orm/pg-core"
import { club } from "./club"
import { clubIsolation } from "./club-isolation"
import { clubProduct } from "./club-product"
import { product } from "./product"
import { user } from "./auth"

export const sale = pgTable(
  "sale",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    date: date("date").notNull(),
    // Display snapshot of who sold it, kept for when the user is deleted.
    soldBy: text("sold_by").notNull(),
    soldByUserId: text("sold_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
  },
  () => [clubIsolation()]
)

export type Sale = typeof sale.$inferSelect
export type NewSale = typeof sale.$inferInsert

export const saleItem = pgTable(
  "sale_item",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    saleId: text("sale_id")
      .notNull()
      .references(() => sale.id, { onDelete: "cascade" }),
    // The sale's club, for row-level security.
    clubId: text("club_id")
      .notNull()
      .references(() => club.id, { onDelete: "cascade" }),
    clubProductId: text("club_product_id").references(() => clubProduct.id, {
      onDelete: "set null",
    }),
    // For stats by category.
    productId: text("product_id").references(() => product.id, {
      onDelete: "set null",
    }),
    // Snapshots taken when the sale is made, so later renames and price or
    // cost changes don't rewrite past sales.
    name: text("name").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: money("unit_price").notNull(),
    unitCost: money("unit_cost"),
  },
  () => [clubIsolation()]
)

export type SaleItem = typeof saleItem.$inferSelect
export type NewSaleItem = typeof saleItem.$inferInsert
