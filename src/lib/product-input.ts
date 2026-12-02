import { z } from "zod"
import { MAX_MONEY } from "@/lib/money"

// Server-side input for a catalog product's shared fields, shared by the stock
// page's and the catalog page's server functions.

export const optionalMoney = z.coerce
  .number()
  .min(0)
  .max(MAX_MONEY)
  .nullable()
  .optional()

export const productFields = z.object({
  name: z.string().trim().min(1),
  category: z.string().trim().min(1),
  cost: optionalMoney,
  price: optionalMoney,
})
