import { describe, expect, it } from "vitest"
import { estimateCost, formatUsd, messageRate } from "@/lib/whatsapp-pricing"

describe("messageRate", () => {
  it("prices by the number's country and the category", () => {
    expect(messageRate("5491122334455", "marketing")).toBe(0.0618)
    expect(messageRate("5491122334455", "utility")).toBe(0.026)
    expect(messageRate("34612345678", "utility")).toBe(0.02)
  })

  it("prefers the longest calling code", () => {
    expect(messageRate("59899123456", "marketing")).toBe(0.074)
    expect(messageRate("59171234567", "utility")).toBe(0.0113)
  })

  it("is null where Meta doesn't deliver the category", () => {
    expect(messageRate("12025550123", "marketing")).toBeNull()
    expect(messageRate("12025550123", "utility")).toBe(0.0034)
  })

  it("is undefined for a country outside the table", () => {
    expect(messageRate("447911123456", "utility")).toBeUndefined()
  })
})

describe("estimateCost", () => {
  it("adds one message per number, or its count", () => {
    const estimate = estimateCost(
      [
        { whatsapp: "5491122334455" },
        { whatsapp: "5493511234567", count: 3 },
        { whatsapp: "34612345678", count: 2 },
      ],
      "utility"
    )
    expect(estimate.priced).toBe(6)
    expect(estimate.total).toBeCloseTo(4 * 0.026 + 2 * 0.02)
    expect(estimate.unpriced).toBe(0)
    expect(estimate.undeliverable).toBe(0)
  })

  it("leaves unknown countries and undeliverable messages out of the total", () => {
    const estimate = estimateCost(
      [
        { whatsapp: "5491122334455" },
        { whatsapp: "12025550123" },
        { whatsapp: "447911123456", count: 2 },
      ],
      "marketing"
    )
    expect(estimate).toEqual({
      total: 0.0618,
      priced: 1,
      unpriced: 2,
      undeliverable: 1,
    })
  })

  it("is zero for no numbers", () => {
    expect(estimateCost([], "marketing")).toEqual({
      total: 0,
      priced: 0,
      unpriced: 0,
      undeliverable: 0,
    })
  })
})

describe("formatUsd", () => {
  // Intl puts a non-breaking space after the symbol.
  it("shows dollars with Argentine separators", () => {
    expect(formatUsd(1234.5)).toBe("US$\u00a01.234,50")
    expect(formatUsd(0)).toBe("US$\u00a00,00")
  })

  it("doesn't round a few messages down to zero", () => {
    expect(formatUsd(0.0034)).toBe("menos de US$\u00a00,01")
  })
})
