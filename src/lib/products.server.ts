import {
  and,
  asc,
  DrizzleQueryError,
  eq,
  ilike,
  notExists,
  sql,
} from "drizzle-orm"
import type { DatabaseError } from "pg"
import { db } from "@/db"
import type { Tx } from "@/db"
import { withClubScope } from "@/db/tenant"
import { club, clubProduct, product } from "@/db/schema"
import type { Product } from "@/db/schema"
import { AppError } from "@/lib/errors"
import { effectivePrice } from "@/lib/inventory"
import type { CatalogProductRow, ClubProductRow } from "@/lib/inventory"

// Data access for the organization's catalog (`product`) and what each club
// carries (`club_product`). Catalog queries filter by organization as well as
// relying on organization_isolation, the way club queries filter by club.

type Executor = typeof db | Tx

export interface NewProductInput {
  name: string
  category: string
  cost?: number | null
  price?: number | null
}

const sameName = (name: string) =>
  sql`lower(btrim(${product.name})) = lower(btrim(${name}))`

/** The club's products joined with the catalog, by name. */
export async function listClubProductRows(
  organizationId: string,
  clubId: string
): Promise<ClubProductRow[]> {
  const rows = await db
    .select({
      id: clubProduct.id,
      productId: product.id,
      name: product.name,
      category: product.category,
      cost: product.cost,
      defaultPrice: product.price,
      price: clubProduct.price,
      stock: clubProduct.stock,
      lowStockThreshold: clubProduct.lowStockThreshold,
    })
    .from(clubProduct)
    .innerJoin(product, eq(product.id, clubProduct.productId))
    .where(
      and(
        eq(clubProduct.clubId, clubId),
        eq(product.organizationId, organizationId)
      )
    )
    .orderBy(asc(product.name))
  return rows.map((r) => ({
    ...r,
    effectivePrice: effectivePrice(r.price, r.defaultPrice),
  }))
}

/** The organization's products the club doesn't carry yet, matching `query`. */
export function searchCatalog(
  organizationId: string,
  clubId: string,
  query: string
) {
  const conds = [
    eq(product.organizationId, organizationId),
    notExists(
      db
        .select({ one: sql`1` })
        .from(clubProduct)
        .where(
          and(
            eq(clubProduct.productId, product.id),
            eq(clubProduct.clubId, clubId)
          )
        )
    ),
  ]
  const trimmed = query.trim()
  if (trimmed)
    conds.push(ilike(product.name, `%${trimmed.replace(/[\\%_]/g, "\\$&")}%`))
  return db
    .select()
    .from(product)
    .where(and(...conds))
    .orderBy(asc(product.name))
    .limit(50)
}

/**
 * A product of the organization by id. Foreign keys ignore row-level
 * security, so every write that takes a product id reads it here first: in
 * the request's scope another organization's product isn't found.
 */
export async function requireOrganizationProduct(
  organizationId: string,
  productId: string,
  executor: Executor = db
): Promise<Product> {
  const rows = await executor
    .select()
    .from(product)
    .where(
      and(eq(product.id, productId), eq(product.organizationId, organizationId))
    )
  const row = rows.at(0)
  if (!row)
    throw new AppError("errors.product.notFound", "No se encontró el producto.")
  return row
}

/**
 * The organization's product with this name (trimmed, case-insensitive),
 * created when there's none. An existing product is returned unchanged.
 */
export async function findOrCreateProduct(
  organizationId: string,
  input: NewProductInput,
  executor: Executor = db
): Promise<{ product: Product; created: boolean }> {
  const name = input.name.trim()
  const inserted = await executor
    .insert(product)
    .values({
      organizationId,
      name,
      category: input.category,
      cost: input.cost ?? null,
      price: input.price ?? null,
    })
    .onConflictDoNothing()
    .returning()
  const created = inserted.at(0)
  if (created) return { product: created, created: true }
  const [existing] = await executor
    .select()
    .from(product)
    .where(and(eq(product.organizationId, organizationId), sameName(name)))
  return { product: existing, created: false }
}

/** Whether another product of the organization already has this name. */
async function productNameTaken(
  organizationId: string,
  name: string,
  exceptId: string
): Promise<boolean> {
  const rows = await db
    .select({ id: product.id })
    .from(product)
    .where(
      and(
        eq(product.organizationId, organizationId),
        sameName(name),
        sql`${product.id} <> ${exceptId}`
      )
    )
  return rows.length > 0
}

/** Whether the club carries the product, which allows editing its shared fields. */
async function clubCarriesProduct(
  clubId: string,
  productId: string
): Promise<boolean> {
  const rows = await db
    .select({ id: clubProduct.id })
    .from(clubProduct)
    .where(
      and(eq(clubProduct.clubId, clubId), eq(clubProduct.productId, productId))
    )
  return rows.length > 0
}

export interface BulkProductRow {
  name: string
  category: string
  price: number
  stock: number
  lowStockThreshold: number
}

/**
 * Loads rows into the club's inventory (the AI tool's bulk load). Each row
 * finds or creates the organization's product by name; a new product takes
 * the row's price as its default, and for an existing one a different price
 * becomes the club's override. The club's row is created or updated.
 */
export function bulkLoadClubProducts(
  organizationId: string,
  clubId: string,
  rows: BulkProductRow[]
) {
  return db.transaction(async (tx) => {
    let createdProducts = 0
    for (const row of rows) {
      const { product: found, created } = await findOrCreateProduct(
        organizationId,
        { name: row.name, category: row.category, price: row.price },
        tx
      )
      if (created) createdProducts++
      const values = {
        price: found.price === row.price ? null : row.price,
        stock: row.stock,
        lowStockThreshold: row.lowStockThreshold,
      }
      await tx
        .insert(clubProduct)
        .values({ ...values, clubId, productId: found.id })
        .onConflictDoUpdate({
          target: [clubProduct.clubId, clubProduct.productId],
          set: values,
        })
    }
    return { loaded: rows.length, createdProducts }
  })
}

export interface ClubProductFields {
  price?: number | null
  stock: number
  lowStockThreshold: number
}

export type AddClubProductInput = ClubProductFields &
  ({ productId: string } | { product: NewProductInput })

/**
 * Adds a catalog product to the club, or a new one to the catalog first. A new
 * product whose name the organization already has reuses that product.
 */
export function addClubProductRecord(
  organizationId: string,
  clubId: string,
  input: AddClubProductInput
) {
  return db.transaction(async (tx) => {
    const productId =
      "productId" in input
        ? (
            await requireOrganizationProduct(
              organizationId,
              input.productId,
              tx
            )
          ).id
        : (await findOrCreateProduct(organizationId, input.product, tx)).product
            .id
    const inserted = await tx
      .insert(clubProduct)
      .values({
        clubId,
        productId,
        price: input.price ?? null,
        stock: input.stock,
        lowStockThreshold: input.lowStockThreshold,
      })
      .onConflictDoNothing()
      .returning()
    const created = inserted.at(0)
    if (!created)
      throw new AppError(
        "errors.product.alreadyInClub",
        "El club ya tiene este producto en su inventario."
      )
    return created
  })
}

const notInClub = () =>
  new AppError(
    "errors.product.notInClub",
    "El club no tiene este producto en su inventario."
  )

/** The club's own fields: its price override, stock and threshold. */
export async function updateClubProductRecord(
  clubId: string,
  id: string,
  input: ClubProductFields
) {
  const rows = await db
    .update(clubProduct)
    .set({
      price: input.price ?? null,
      stock: input.stock,
      lowStockThreshold: input.lowStockThreshold,
    })
    .where(and(eq(clubProduct.id, id), eq(clubProduct.clubId, clubId)))
    .returning()
  const updated = rows.at(0)
  if (!updated) throw notInClub()
  return updated
}

/**
 * The catalog's shared fields, edited from a club's stock page, which change
 * the product for every club of the organization. Only a product the club
 * carries can be edited, so a club can't change one it never sees.
 */
export async function updateProductRecord(
  organizationId: string,
  clubId: string,
  id: string,
  input: NewProductInput
) {
  if (!(await clubCarriesProduct(clubId, id))) throw notInClub()
  return updateCatalogProductRecord(organizationId, id, input)
}

const duplicateName = () =>
  new AppError(
    "errors.product.duplicateName",
    "Ya existe otro producto con ese nombre."
  )

/** The catalog's shared fields, from the catalog page. */
export async function updateCatalogProductRecord(
  organizationId: string,
  id: string,
  input: NewProductInput
): Promise<Product> {
  const name = input.name.trim()
  if (await productNameTaken(organizationId, name, id)) throw duplicateName()
  const rows = await db
    .update(product)
    .set({
      name,
      category: input.category,
      cost: input.cost ?? null,
      price: input.price ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(product.id, id), eq(product.organizationId, organizationId)))
    .returning()
  const updated = rows.at(0)
  if (!updated)
    throw new AppError("errors.product.notFound", "No se encontró el producto.")
  return updated
}

/**
 * Every product of the organization with the clubs that carry it. Each club's
 * `club_product` rows are only visible in that club's scope, so they're read
 * one club at a time.
 */
export async function listCatalogRows(
  organizationId: string
): Promise<CatalogProductRow[]> {
  const [products, clubs] = await Promise.all([
    db
      .select()
      .from(product)
      .where(eq(product.organizationId, organizationId))
      .orderBy(asc(product.name)),
    db
      .select({ id: club.id, name: club.name })
      .from(club)
      .orderBy(asc(club.name)),
  ])
  const carried = await Promise.all(
    clubs.map((c) =>
      withClubScope(c.id, () =>
        db
          .select({ productId: clubProduct.productId })
          .from(clubProduct)
          .where(eq(clubProduct.clubId, c.id))
      )
    )
  )
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    cost: p.cost,
    price: p.price,
    clubs: clubs.filter((_, i) =>
      carried[i].some((row) => row.productId === p.id)
    ),
  }))
}

/** A new product in the catalog, carried by no club yet. */
export async function createCatalogProductRecord(
  organizationId: string,
  input: NewProductInput
): Promise<Product> {
  const { product: created, created: isNew } = await findOrCreateProduct(
    organizationId,
    input
  )
  if (!isNew) throw duplicateName()
  return created
}

const FOREIGN_KEY_VIOLATION = "23503"

/**
 * Deletes a product from the catalog. A club that carries it blocks the
 * delete (club_product's foreign key, which sees every club's rows); past
 * sales keep their snapshot and lose the link.
 */
export async function deleteCatalogProductRecord(
  organizationId: string,
  id: string
): Promise<{ id: string }> {
  try {
    const rows = await db
      .delete(product)
      .where(
        and(eq(product.id, id), eq(product.organizationId, organizationId))
      )
      .returning({ id: product.id })
    const deleted = rows.at(0)
    if (!deleted)
      throw new AppError(
        "errors.product.notFound",
        "No se encontró el producto."
      )
    return deleted
  } catch (error) {
    if (
      error instanceof DrizzleQueryError &&
      (error.cause as Partial<DatabaseError> | undefined)?.code ===
        FOREIGN_KEY_VIOLATION
    )
      throw new AppError(
        "errors.product.inUse",
        "Algún club tiene este producto en su inventario. Quítalo de todos los clubes antes de eliminarlo."
      )
    throw error
  }
}
