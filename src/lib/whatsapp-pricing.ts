/**
 * What Meta charges for WhatsApp template messages, to show an estimate
 * before a club sends a broadcast or turns reminders on. Meta charges per
 * delivered template message, by its category and the recipient's country
 * (its calling code). Pure, so the server computes and the UI formats.
 *
 * List rates in USD from Meta's rate card (as republished by Twilio,
 * September 2026), for the countries the app reads phones in. Utility
 * templates sent inside the 24-hour customer service window are free, so
 * the estimates are an upper bound. Update the table when Meta changes it.
 */
import type { TemplateCategory } from "@/lib/message-templates"

export const RATES_AS_OF = "septiembre de 2026"

interface MarketRates {
  // Null where Meta doesn't deliver that category (marketing to US numbers).
  marketing: number | null
  utility: number
}

// Calling code → rates. Bolivia, Paraguay and Uruguay share Meta's "Rest of
// Latin America" market; the US and Canada share "North America".
const RATES: Record<string, MarketRates> = {
  "1": { marketing: null, utility: 0.0034 },
  "34": { marketing: 0.0707, utility: 0.02 },
  "51": { marketing: 0.0703, utility: 0.03 },
  "52": { marketing: 0.0397, utility: 0.0085 },
  "54": { marketing: 0.0618, utility: 0.026 },
  "55": { marketing: 0.0625, utility: 0.0068 },
  "56": { marketing: 0.0889, utility: 0.02 },
  "57": { marketing: 0.0125, utility: 0.0008 },
  "591": { marketing: 0.074, utility: 0.0113 },
  "595": { marketing: 0.074, utility: 0.0113 },
  "598": { marketing: 0.074, utility: 0.0113 },
}

// Longest first, so "591" wins over a shorter code.
const CALLING_CODES = Object.keys(RATES).sort((a, b) => b.length - a.length)

/**
 * The price of one message of the category to a WhatsApp number (its
 * digits, country code first): a number, null when Meta doesn't deliver
 * it, or undefined for a country the table doesn't cover.
 */
export function messageRate(
  whatsapp: string,
  category: TemplateCategory
): number | null | undefined {
  const code = CALLING_CODES.find((c) => whatsapp.startsWith(c))
  if (code === undefined) return undefined
  return RATES[code][category]
}

export interface CostEstimate {
  // USD for the messages that have a rate.
  total: number
  priced: number
  // Countries outside the table: not in the total.
  unpriced: number
  // Messages Meta won't deliver (marketing to US numbers).
  undeliverable: number
}

/** The cost of sending a message of the category to each number, once per entry. */
export function estimateCost(
  numbers: Iterable<{ whatsapp: string; count?: number }>,
  category: TemplateCategory
): CostEstimate {
  const estimate: CostEstimate = {
    total: 0,
    priced: 0,
    unpriced: 0,
    undeliverable: 0,
  }
  for (const { whatsapp, count = 1 } of numbers) {
    const rate = messageRate(whatsapp, category)
    if (rate === undefined) estimate.unpriced += count
    else if (rate === null) estimate.undeliverable += count
    else {
      estimate.total += rate * count
      estimate.priced += count
    }
  }
  return estimate
}

const usd = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** An amount in dollars as the app shows it ("US$ 12,34"). */
export function formatUsd(amount: number): string {
  // Below a cent, show "menos de US$ 0,01" rather than a misleading zero.
  if (amount > 0 && amount < 0.01) return `menos de ${usd.format(0.01)}`
  return usd.format(amount)
}
