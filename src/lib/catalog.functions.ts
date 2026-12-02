import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireOrganizationId, requirePermission } from "@/lib/auth.server"
import { productFields } from "@/lib/product-input"
import {
  createCatalogProductRecord,
  deleteCatalogProductRecord,
  listCatalogRows,
  updateCatalogProductRecord,
} from "@/lib/products.server"

// The organization's catalog as a whole, across its clubs. Each club's own
// side (price, stock) stays on its stock page (inventory.functions.ts).

export const listCatalog = createServerFn({ method: "GET" }).handler(
  async () => {
    await requirePermission("catalog:manage")
    return listCatalogRows(requireOrganizationId())
  }
)

export const createCatalogProduct = createServerFn({ method: "POST" })
  .validator((data: unknown) => productFields.parse(data))
  .handler(async ({ data }) => {
    await requirePermission("catalog:manage")
    return createCatalogProductRecord(requireOrganizationId(), data)
  })

export const updateCatalogProduct = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    productFields.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    await requirePermission("catalog:manage")
    const { id, ...fields } = data
    return updateCatalogProductRecord(requireOrganizationId(), id, fields)
  })

export const deleteCatalogProduct = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    await requirePermission("catalog:manage")
    return deleteCatalogProductRecord(requireOrganizationId(), data.id)
  })
