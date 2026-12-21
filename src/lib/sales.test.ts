import { describe, expect, it } from "vitest"
import { canEditSale, saleEditableUntil, saleTotal } from "./sales"

describe("saleTotal", () => {
  it("returns 0 for a sale with no items", () => {
    expect(saleTotal({ items: [] })).toBe(0)
  })

  it("multiplies quantity by unit price for a single line item", () => {
    expect(
      saleTotal({ items: [{ item: "Ball", quantity: 3, unitPrice: 2.5 }] })
    ).toBe(7.5)
  })

  it("sums multiple line items", () => {
    const total = saleTotal({
      items: [
        { item: "Water", quantity: 6, unitPrice: 1.5 },
        { item: "Energy Drink", quantity: 3, unitPrice: 2.5 },
      ],
    })
    expect(total).toBeCloseTo(16.5)
  })
})

describe("sale edit window", () => {
  const recordedAt = new Date("2026-03-01T10:00:00Z")

  it("ends the window's hours after the sale was recorded", () => {
    expect(saleEditableUntil(recordedAt, 24)).toEqual(
      new Date("2026-03-02T10:00:00Z")
    )
  })

  it("has no window when the club doesn't allow edits", () => {
    expect(saleEditableUntil(recordedAt, 0)).toBeNull()
    expect(canEditSale(recordedAt, 0, recordedAt)).toBe(false)
  })

  it("allows edits until the window ends, not after", () => {
    expect(canEditSale(recordedAt, 24, new Date("2026-03-02T09:59:59Z"))).toBe(
      true
    )
    expect(canEditSale(recordedAt, 24, new Date("2026-03-02T10:00:00Z"))).toBe(
      false
    )
  })
})
