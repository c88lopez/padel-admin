import { and, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { clubProduct, product, sale, saleItem, user } from "@/db/schema"
import { AppError } from "@/lib/errors"
import {
  aggregateQuantities,
  effectivePrice,
  findStockShortages,
} from "@/lib/inventory"
import type { SaleLine } from "@/lib/inventory"
import type { SaleLineItem } from "@/lib/sales"
import type { Actor } from "@/lib/users"

export interface SaleRecord {
  id: string
  date: string
  soldBy: string
  items: SaleLineItem[]
}

/**
 * The club's sales, newest first. "Sold by" is the user's current name, or
 * the name saved at sale time once the user is gone.
 */
export async function listSaleRecords(clubId: string): Promise<SaleRecord[]> {
  const sales = await db
    .select({
      id: sale.id,
      date: sale.date,
      soldBy: sql<string>`coalesce(${user.name}, ${sale.soldBy})`,
    })
    .from(sale)
    .leftJoin(user, eq(sale.soldByUserId, user.id))
    .where(eq(sale.clubId, clubId))
    .orderBy(desc(sale.date), desc(sale.createdAt))
  const saleIds = sales.map((s) => s.id)
  const lines =
    saleIds.length > 0
      ? await db
          .select()
          .from(saleItem)
          .where(inArray(saleItem.saleId, saleIds))
      : []

  const linesBySale = new Map<string, SaleLineItem[]>()
  for (const line of lines) {
    const arr = linesBySale.get(line.saleId) ?? []
    arr.push({
      item: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    })
    linesBySale.set(line.saleId, arr)
  }

  return sales.map((s) => ({ ...s, items: linesBySale.get(s.id) ?? [] }))
}

export interface SaleInput {
  date: string
  items: SaleLine[]
}

/**
 * Records a sale in the club. Prices come from the server: the club's
 * override or the catalog's default, snapshotted on each line with the cost,
 * so later changes leave past sales alone.
 */
export function createSaleRecord(
  clubId: string,
  soldBy: Actor,
  data: SaleInput
) {
  return db.transaction(async (tx) => {
    const ids = [...new Set(data.items.map((i) => i.clubProductId))]
    // Lock the club's rows, not the shared product: two sales can't both
    // pass the stock check, and other clubs' sales don't wait on this one.
    const rows = await tx
      .select({
        id: clubProduct.id,
        productId: product.id,
        name: product.name,
        cost: product.cost,
        defaultPrice: product.price,
        price: clubProduct.price,
        stock: clubProduct.stock,
      })
      .from(clubProduct)
      .innerJoin(product, eq(product.id, clubProduct.productId))
      .where(and(inArray(clubProduct.id, ids), eq(clubProduct.clubId, clubId)))
      .for("update", { of: clubProduct })

    const byId = new Map(rows.map((r) => [r.id, r]))
    const unpriced = rows.find(
      (r) => effectivePrice(r.price, r.defaultPrice) === null
    )
    if (unpriced)
      throw new AppError(
        "errors.sale.missingPrice",
        `${unpriced.name} no tiene precio`,
        { name: unpriced.name }
      )

    const shortages = findStockShortages(data.items, rows)
    if (shortages.length > 0) {
      const detail = shortages
        .map((s) => `${s.name} (${s.requested}/${s.available})`)
        .join(", ")
      throw new AppError(
        "errors.sale.insufficientStock",
        `Stock insuficiente: ${detail}`
      )
    }

    const [createdSale] = await tx
      .insert(sale)
      .values({
        date: data.date,
        soldBy: soldBy.name,
        soldByUserId: soldBy.userId,
        clubId,
      })
      .returning()

    await tx.insert(saleItem).values(
      data.items.map((i) => {
        // Present: a missing row would have been reported as a shortage.
        const row = byId.get(i.clubProductId)!
        return {
          saleId: createdSale.id,
          clubId,
          clubProductId: row.id,
          productId: row.productId,
          name: row.name,
          quantity: i.quantity,
          unitPrice: effectivePrice(row.price, row.defaultPrice)!,
          unitCost: row.cost,
        }
      })
    )

    for (const [id, qty] of aggregateQuantities(data.items)) {
      await tx
        .update(clubProduct)
        .set({ stock: sql`${clubProduct.stock} - ${qty}` })
        .where(and(eq(clubProduct.id, id), eq(clubProduct.clubId, clubId)))
    }

    return createdSale
  })
}
