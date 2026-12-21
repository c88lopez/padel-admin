import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import {
  currentClubId,
  requirePermission,
  resolveActiveClubId,
} from "@/lib/auth.server"
import { getAppSettingsRecord } from "@/lib/app-settings.server"
import {
  createSaleRecord,
  listSaleRecords,
  updateSaleRecord,
} from "@/lib/sales.server"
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

const updateInput = saleInput.extend({ id: z.string().min(1) })

export type { SaleRecord } from "@/lib/sales.server"

async function editWindowHours(clubId: string) {
  return (await getAppSettingsRecord(clubId)).sales.editWindowHours
}

export const listSales = createServerFn({ method: "GET" }).handler(
  async (): Promise<SaleRecord[]> => {
    const clubId = await currentClubId()
    return listSaleRecords(clubId, await editWindowHours(clubId))
  }
)

async function requireSalesWriter() {
  const session = await requirePermission("inventory:manage")
  const clubId = await resolveActiveClubId(session.user)
  if (!clubId)
    throw new AppError(
      "errors.clubContextRequired",
      "Esta acción requiere un club activo."
    )
  return { session, clubId }
}

export const createSale = createServerFn({ method: "POST" })
  .validator((data: unknown) => saleInput.parse(data))
  .handler(async ({ data }) => {
    const { session, clubId } = await requireSalesWriter()
    return createSaleRecord(
      clubId,
      { userId: session.user.id, name: session.user.name },
      data
    )
  })

export const updateSale = createServerFn({ method: "POST" })
  .validator((data: unknown) => updateInput.parse(data))
  .handler(async ({ data: { id, ...data } }) => {
    const { clubId } = await requireSalesWriter()
    return updateSaleRecord(clubId, id, await editWindowHours(clubId), data)
  })
