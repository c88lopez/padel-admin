import { and, desc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import type { Tx } from "@/db"
import { clubProduct, product, sale, saleItem, user } from "@/db/schema"
import { AppError } from "@/lib/errors"
import {
  effectivePrice,
  findStockShortages,
  stockChanges,
  withReturnedStock,
} from "@/lib/inventory"
import type { SaleLine } from "@/lib/inventory"
import { canEditSale, saleEditableUntil } from "@/lib/sales"
import type { SaleLineItem } from "@/lib/sales"
import type { Actor } from "@/lib/users"

export interface SaleRecord {
  id: string
  date: string
  soldBy: string
  items: SaleLineItem[]
  // ISO time until which the sale can be edited; null when it can't be.
  editableUntil: string | null
}

/**
 * The club's sales, newest first. "Sold by" is the user's current name, or
 * the name saved at sale time once the user is gone. `editWindowHours` is the
 * club's sale edit window, for each sale's `editableUntil`.
 */
export async function listSaleRecords(
  clubId: string,
  editWindowHours: number
): Promise<SaleRecord[]> {
  const sales = await db
    .select({
      id: sale.id,
      date: sale.date,
      soldBy: sql<string>`coalesce(${user.name}, ${sale.soldBy})`,
      createdAt: sale.createdAt,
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
      clubProductId: line.clubProductId,
    })
    linesBySale.set(line.saleId, arr)
  }

  const now = new Date()
  return sales.map(({ createdAt, ...s }) => {
    const items = linesBySale.get(s.id) ?? []
    // A line whose product the club removed can't be put back in the form.
    const until = items.every((i) => i.clubProductId)
      ? saleEditableUntil(createdAt, editWindowHours)
      : null
    return {
      ...s,
      items,
      editableUntil: until && now < until ? until.toISOString() : null,
    }
  })
}

export interface SaleInput {
  date: string
  items: SaleLine[]
}

// Locks the club's rows, not the shared product: two sales can't both pass
// the stock check, and other clubs' sales don't wait on this one.
function lockClubProducts(tx: Tx, clubId: string, ids: string[]) {
  return tx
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
}

type LockedRow = Awaited<ReturnType<typeof lockClubProducts>>[number]

function assertPriced(rows: LockedRow[]) {
  const unpriced = rows.find(
    (r) => effectivePrice(r.price, r.defaultPrice) === null
  )
  if (unpriced)
    throw new AppError(
      "errors.sale.missingPrice",
      `${unpriced.name} no tiene precio`,
      { name: unpriced.name }
    )
}

function assertInStock(items: SaleLine[], levels: LockedRow[]) {
  const shortages = findStockShortages(items, levels)
  if (shortages.length === 0) return
  const detail = shortages
    .map((s) => `${s.name} (${s.requested}/${s.available})`)
    .join(", ")
  throw new AppError(
    "errors.sale.insufficientStock",
    `Stock insuficiente: ${detail}`
  )
}

async function applyStockChanges(
  tx: Tx,
  clubId: string,
  changes: Map<string, number>
) {
  for (const [id, change] of changes) {
    await tx
      .update(clubProduct)
      .set({ stock: sql`${clubProduct.stock} + ${change}` })
      .where(and(eq(clubProduct.id, id), eq(clubProduct.clubId, clubId)))
  }
}

const uniqueIds = (lines: SaleLine[]) => [
  ...new Set(lines.map((l) => l.clubProductId)),
]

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
    const rows = await lockClubProducts(tx, clubId, uniqueIds(data.items))
    assertPriced(rows)
    assertInStock(data.items, rows)

    const [createdSale] = await tx
      .insert(sale)
      .values({
        date: data.date,
        soldBy: soldBy.name,
        soldByUserId: soldBy.userId,
        clubId,
      })
      .returning()

    const byId = new Map(rows.map((r) => [r.id, r]))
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

    await applyStockChanges(tx, clubId, stockChanges([], data.items))
    return createdSale
  })
}

/**
 * Replaces a sale's date and lines, within the club's edit window
 * (`editWindowHours` after it was recorded). Products it already had keep the
 * price and cost they were sold at; new ones are priced like a new sale. Stock
 * moves by the difference: what the sale no longer takes goes back.
 */
export function updateSaleRecord(
  clubId: string,
  saleId: string,
  editWindowHours: number,
  data: SaleInput
) {
  return db.transaction(async (tx) => {
    const existing = (
      await tx
        .select({ id: sale.id, createdAt: sale.createdAt })
        .from(sale)
        .where(and(eq(sale.id, saleId), eq(sale.clubId, clubId)))
        .for("update")
    ).at(0)
    if (!existing)
      throw new AppError("errors.sale.notFound", "La venta no existe.")
    if (!canEditSale(existing.createdAt, editWindowHours))
      throw new AppError(
        "errors.sale.editWindowClosed",
        "El plazo para editar esta venta ya terminó."
      )

    const oldLines = await tx
      .select()
      .from(saleItem)
      .where(eq(saleItem.saleId, saleId))
    const before: SaleLine[] = []
    for (const line of oldLines) {
      if (!line.clubProductId)
        throw new AppError(
          "errors.sale.productRemoved",
          `${line.name} ya no está en el club: esta venta no se puede editar.`,
          { name: line.name }
        )
      before.push({
        clubProductId: line.clubProductId,
        quantity: line.quantity,
      })
    }
    const sold = new Map(oldLines.map((l) => [l.clubProductId, l]))

    const rows = await lockClubProducts(
      tx,
      clubId,
      uniqueIds([...before, ...data.items])
    )
    assertPriced(rows.filter((r) => !sold.has(r.id)))
    assertInStock(data.items, withReturnedStock(rows, before))

    await tx.update(sale).set({ date: data.date }).where(eq(sale.id, saleId))
    await tx.delete(saleItem).where(eq(saleItem.saleId, saleId))
    const byId = new Map(rows.map((r) => [r.id, r]))
    await tx.insert(saleItem).values(
      data.items.map((i) => {
        const previous = sold.get(i.clubProductId)
        if (previous)
          return {
            saleId,
            clubId,
            clubProductId: i.clubProductId,
            productId: previous.productId,
            name: previous.name,
            quantity: i.quantity,
            unitPrice: previous.unitPrice,
            unitCost: previous.unitCost,
          }
        // Present: a missing row would have been reported as a shortage.
        const row = byId.get(i.clubProductId)!
        return {
          saleId,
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

    await applyStockChanges(tx, clubId, stockChanges(before, data.items))
    return { id: saleId }
  })
}
