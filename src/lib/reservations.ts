// Pure reservation definitions, safe to import anywhere.

export const PAYMENT_STATUSES = ["paid", "partial", "unpaid"] as const

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]
