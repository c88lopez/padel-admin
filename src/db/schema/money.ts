import { numeric } from "drizzle-orm/pg-core"

// Amounts of money: exact decimals, not floats, so sums don't drift. Read and
// written as JS numbers. The largest value is `MAX_MONEY` (`src/lib/money.ts`),
// and Postgres rounds extra decimals to cents.
export const money = (name: string) =>
  numeric(name, { precision: 10, scale: 2, mode: "number" })
