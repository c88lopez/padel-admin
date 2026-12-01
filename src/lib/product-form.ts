import { z } from "zod"
import { MAX_MONEY } from "./money"

// The product drawers' forms. Optional money fields are strings while
// editing: "" means none (no cost, no default price, or the club using the
// default price).

export function isOptionalMoney(value: string): boolean {
  if (value.trim() === "") return true
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 && n <= MAX_MONEY
}

export function moneyValue(amount: number | null | undefined): string {
  return amount == null ? "" : String(amount)
}

export function parseOptionalMoney(value: string): number | null {
  return value.trim() === "" ? null : Number(value)
}

const optionalMoney = (message: string) =>
  z.string().refine(isOptionalMoney, message)

// Required, but an empty field is `undefined` (not 0) so it fails as required
// instead of silently defaulting to zero.
const requiredCount = (required: string, negative: string) =>
  z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    z.coerce.number({ message: required }).int().min(0, negative)
  )

export const productFieldsSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio"),
  category: z.string().min(1, "La categoría es obligatoria"),
  cost: optionalMoney("El costo debe ser un número entre 0 y 99.999.999,99"),
  defaultPrice: optionalMoney(
    "El precio por defecto debe ser un número entre 0 y 99.999.999,99"
  ),
})

export const clubFieldsSchema = z.object({
  price: optionalMoney("El precio debe ser un número entre 0 y 99.999.999,99"),
  stock: requiredCount(
    "El stock es obligatorio",
    "El stock no puede ser negativo"
  ),
  lowStockThreshold: requiredCount(
    "El umbral de stock bajo es obligatorio",
    "El umbral no puede ser negativo"
  ),
})

export type ProductFieldsInput = z.infer<typeof productFieldsSchema>

// While editing, the counts may be empty until the user types a value.
export interface ClubFieldsInput {
  price: string
  stock?: number
  lowStockThreshold?: number
}

/** The shared fields as the server functions take them. */
export function productPayload(values: ProductFieldsInput) {
  return {
    name: values.name.trim(),
    category: values.category,
    cost: parseOptionalMoney(values.cost),
    price: parseOptionalMoney(values.defaultPrice),
  }
}

/** The club's fields as the server functions take them. */
export function clubPayload(values: ClubFieldsInput) {
  return {
    price: parseOptionalMoney(values.price),
    stock: values.stock ?? 0,
    lowStockThreshold: values.lowStockThreshold ?? 0,
  }
}
