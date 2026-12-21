export interface SaleLineItem {
  item: string
  quantity: number
  unitPrice: number
  // Null once the club stopped carrying the product.
  clubProductId?: string | null
}

export interface Sale {
  id: string
  date: string
  soldBy?: string
  items: SaleLineItem[]
}

export function saleTotal(sale: Pick<Sale, "items">): number {
  return sale.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0)
}

/**
 * Until when a sale recorded at `recordedAt` can be edited, given the club's
 * window in hours; null when the club doesn't allow edits.
 */
export function saleEditableUntil(
  recordedAt: Date,
  windowHours: number
): Date | null {
  if (windowHours <= 0) return null
  return new Date(recordedAt.getTime() + windowHours * 60 * 60 * 1000)
}

export function canEditSale(
  recordedAt: Date,
  windowHours: number,
  now: Date = new Date()
): boolean {
  const until = saleEditableUntil(recordedAt, windowHours)
  return until !== null && now < until
}
