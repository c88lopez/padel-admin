// Pure customer definitions, safe to import anywhere.

export const GENDERS = ["Male", "Female"] as const

export type Gender = (typeof GENDERS)[number]

/**
 * Splits customers into those with a Player login and the rest, keeping each
 * group's order, so pickers can list the Players first.
 */
export function splitByAccount<T extends { hasAccount?: boolean }>(
  customers: readonly T[]
): { players: T[]; others: T[] } {
  return {
    players: customers.filter((c) => c.hasAccount === true),
    others: customers.filter((c) => c.hasAccount !== true),
  }
}
