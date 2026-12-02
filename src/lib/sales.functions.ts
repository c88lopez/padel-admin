import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import {
  currentClubId,
  requirePermission,
  resolveActiveClubId,
} from "@/lib/auth.server"
import { createSaleRecord, listSaleRecords } from "@/lib/sales.server"
import type { SaleRecord } from "@/lib/sales.server"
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

export type { SaleRecord } from "@/lib/sales.server"

export const listSales = createServerFn({ method: "GET" }).handler(
  async (): Promise<SaleRecord[]> => listSaleRecords(await currentClubId())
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
    return createSaleRecord(
      clubId,
      { userId: session.user.id, name: session.user.name },
      data
    )
  })
