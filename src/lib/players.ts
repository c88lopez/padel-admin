// Pure customer definitions, safe to import anywhere.

export const GENDERS = ["Male", "Female"] as const

export type Gender = (typeof GENDERS)[number]
