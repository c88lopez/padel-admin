// Stock categories are stored as the English value the item form saves
// ("Drinks", …). Known ones are shown in Spanish; anything else (e.g. from a
// CSV import) is shown as stored.
const STOCK_CATEGORY_LABELS: Partial<Record<string, string>> = {
  Drinks: "Bebidas",
  Equipment: "Equipamiento",
  Accessories: "Accesorios",
  // Sales of products without a category (stats.ts).
  Other: "Otros",
}

export function stockCategoryLabel(category: string): string {
  return STOCK_CATEGORY_LABELS[category] ?? category
}

/**
 * The price a club charges for a product: its own override, or else the
 * catalog's default. Null means the product has no price and can't be sold.
 */
export function effectivePrice(
  clubPrice: number | null,
  defaultPrice: number | null
): number | null {
  return clubPrice ?? defaultPrice
}

/** A product as a club carries it: the catalog's fields plus the club's. */
export interface ClubProductRow {
  id: string
  productId: string
  name: string
  category: string
  cost: number | null
  defaultPrice: number | null
  /** The club's override; null means the default applies. */
  price: number | null
  effectivePrice: number | null
  stock: number
  lowStockThreshold: number
}

/** A catalog product with the clubs that carry it, for the catalog page. */
export interface CatalogProductRow {
  id: string
  name: string
  category: string
  cost: number | null
  /** The default price; null when the product has none. */
  price: number | null
  clubs: { id: string; name: string }[]
}

export interface StockLevel {
  id: string
  name: string
  stock: number
}

export interface SaleLine {
  clubProductId: string
  quantity: number
}

export interface StockShortage {
  name: string
  available: number
  requested: number
}

/**
 * Sums the requested quantity per club product across line items, so duplicate
 * lines for the same product are combined into a single total. Shared by
 * shortage detection and the stock-decrement step of a sale.
 */
export function aggregateQuantities(lines: SaleLine[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const line of lines) {
    totals.set(
      line.clubProductId,
      (totals.get(line.clubProductId) ?? 0) + line.quantity
    )
  }
  return totals
}

/**
 * Given the line items of a sale and the current stock levels, returns the
 * items that don't have enough stock to fulfil the sale. Quantities for the
 * same product across multiple lines are aggregated. An empty array means the
 * sale can be fulfilled.
 */
export function findStockShortages(
  lines: SaleLine[],
  levels: StockLevel[]
): StockShortage[] {
  const requested = aggregateQuantities(lines)

  const byId = new Map(levels.map((level) => [level.id, level]))
  const shortages: StockShortage[] = []
  for (const [id, quantity] of requested) {
    const level = byId.get(id)
    const available = level?.stock ?? 0
    if (quantity > available) {
      shortages.push({
        name: level?.name ?? id,
        available,
        requested: quantity,
      })
    }
  }
  return shortages
}

/**
 * The stock levels with the given lines' quantities put back, for checking an
 * edited sale against what its earlier version had taken.
 */
export function withReturnedStock<T extends StockLevel>(
  levels: T[],
  returned: SaleLine[]
): T[] {
  const back = aggregateQuantities(returned)
  return levels.map((level) => ({
    ...level,
    stock: level.stock + (back.get(level.id) ?? 0),
  }))
}

/**
 * How much each club product's stock changes when a sale's lines go from
 * `before` to `after`: positive puts stock back. Products whose total doesn't
 * change are left out.
 */
export function stockChanges(
  before: SaleLine[],
  after: SaleLine[]
): Map<string, number> {
  const changes = new Map(aggregateQuantities(before))
  for (const [id, qty] of aggregateQuantities(after)) {
    changes.set(id, (changes.get(id) ?? 0) - qty)
  }
  for (const [id, change] of changes) if (change === 0) changes.delete(id)
  return changes
}
