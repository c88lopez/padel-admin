import { createServerFn } from "@tanstack/react-start"
import { desc, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { sale, saleItem } from "@/db/schema"
import {
  currentClubId,
  requirePermission,
  resolveActiveClubId,
} from "@/lib/auth.server"
import { createSaleRecord } from "@/lib/sales.server"
import type { SaleLineItem } from "@/lib/sales"
import { AppError } from "@/lib/errors"

const saleInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  items: z
    .array(
      z.object({
        clubProductId: z.string().min(1),
        quantity: z.coerce.number().int().positive(),
      })
    )
    .min(1),
})

export interface SaleRecord {
  id: string
  date: string
  soldBy: string
  items: SaleLineItem[]
}

export const listSales = createServerFn({ method: "GET" }).handler(
  async (): Promise<SaleRecord[]> => {
    const clubId = await currentClubId()
    const sales = await db
      .select()
      .from(sale)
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

    return sales.map((s) => ({
      id: s.id,
      date: s.date,
      soldBy: s.soldBy,
      items: linesBySale.get(s.id) ?? [],
    }))
  }
)

export const createSale = createServerFn({ method: "POST" })
  .validator((data: unknown) => saleInput.parse(data))
  .handler(async ({ data }) => {
    const session = await requirePermission("inventory:manage")
    const clubId = await resolveActiveClubId(session.user)
    if (!clubId)
      throw new AppError(
        "errors.clubContextRequired",
        "Esta acción requiere un club activo."
      )
    return createSaleRecord(clubId, session.user.name, data)
  })
