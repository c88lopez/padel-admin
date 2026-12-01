import { createServerFn } from "@tanstack/react-start"
import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { clubProduct } from "@/db/schema"
import {
  currentClubId,
  requireClubId,
  requireOrganizationId,
} from "@/lib/auth.server"
import { MAX_MONEY } from "@/lib/money"
import {
  addClubProductRecord,
  listClubProductRows,
  searchCatalog,
  updateClubProductRecord,
  updateProductRecord,
} from "@/lib/products.server"

const optionalMoney = z.coerce
  .number()
  .min(0)
  .max(MAX_MONEY)
  .nullable()
  .optional()

const productFields = z.object({
  name: z.string().trim().min(1),
  category: z.string().trim().min(1),
  cost: optionalMoney,
  price: optionalMoney,
})

const clubFields = z.object({
  price: optionalMoney,
  stock: z.coerce.number().int().min(0),
  lowStockThreshold: z.coerce.number().int().min(0),
})

const addInput = z.union([
  clubFields.extend({ productId: z.string().min(1) }),
  clubFields.extend({ product: productFields }),
])

export const listClubProducts = createServerFn({ method: "GET" }).handler(
  async () => {
    const clubId = await currentClubId()
    return listClubProductRows(requireOrganizationId(), clubId)
  }
)

// The organization's catalog minus what the club already carries, for the add
// drawer.
export const searchProducts = createServerFn({ method: "GET" })
  .validator((data: unknown) =>
    z.object({ query: z.string().max(100).default("") }).parse(data)
  )
  .handler(async ({ data }) => {
    const clubId = await requireClubId("inventory:manage")
    return searchCatalog(requireOrganizationId(), clubId, data.query)
  })

export const addClubProduct = createServerFn({ method: "POST" })
  .validator((data: unknown) => addInput.parse(data))
  .handler(async ({ data }) => {
    const clubId = await requireClubId("inventory:manage")
    return addClubProductRecord(requireOrganizationId(), clubId, data)
  })

export const updateClubProduct = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    clubFields.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    const clubId = await requireClubId("inventory:manage")
    const { id, ...fields } = data
    return updateClubProductRecord(clubId, id, fields)
  })

export const updateProduct = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    productFields.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    const clubId = await requireClubId("inventory:manage")
    const { id, ...fields } = data
    return updateProductRecord(requireOrganizationId(), clubId, id, fields)
  })

export const setStockLevel = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({ id: z.string().min(1), stock: z.coerce.number().int().min(0) })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const clubId = await requireClubId("inventory:manage")
    const [updated] = await db
      .update(clubProduct)
      .set({ stock: data.stock })
      .where(and(eq(clubProduct.id, data.id), eq(clubProduct.clubId, clubId)))
      .returning()
    return updated
  })

// Removes the product from the club. The catalog keeps it: other clubs may
// carry it.
export const removeClubProduct = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const clubId = await requireClubId("inventory:manage")
    await db
      .delete(clubProduct)
      .where(and(eq(clubProduct.id, data.id), eq(clubProduct.clubId, clubId)))
    return { id: data.id }
  })
