import { describe, expect, it } from "vitest"
import {
  aggregateQuantities,
  stockChanges,
  withReturnedStock,
  effectivePrice,
  findStockShortages,
  stockCategoryLabel,
} from "./inventory"

const levels = [
  { id: "a", name: "Water Bottle", stock: 10 },
  { id: "b", name: "Energy Drink", stock: 2 },
]

describe("findStockShortages", () => {
  it("returns no shortages when stock is sufficient", () => {
    const result = findStockShortages(
      [
        { clubProductId: "a", quantity: 5 },
        { clubProductId: "b", quantity: 2 },
      ],
      levels
    )
    expect(result).toEqual([])
  })

  it("flags a line that exceeds available stock", () => {
    const result = findStockShortages(
      [{ clubProductId: "b", quantity: 5 }],
      levels
    )
    expect(result).toEqual([
      { name: "Energy Drink", available: 2, requested: 5 },
    ])
  })

  it("aggregates quantities across multiple lines for the same product", () => {
    const result = findStockShortages(
      [
        { clubProductId: "a", quantity: 6 },
        { clubProductId: "a", quantity: 6 },
      ],
      levels
    )
    expect(result).toEqual([
      { name: "Water Bottle", available: 10, requested: 12 },
    ])
  })

  it("treats an unknown product as having zero stock", () => {
    const result = findStockShortages(
      [{ clubProductId: "missing", quantity: 1 }],
      levels
    )
    expect(result).toEqual([{ name: "missing", available: 0, requested: 1 }])
  })
})

describe("aggregateQuantities", () => {
  it("returns an empty map for no lines", () => {
    expect(aggregateQuantities([]).size).toBe(0)
  })

  it("sums quantities per club product across duplicate lines", () => {
    const totals = aggregateQuantities([
      { clubProductId: "a", quantity: 2 },
      { clubProductId: "b", quantity: 5 },
      { clubProductId: "a", quantity: 3 },
    ])
    expect(totals.get("a")).toBe(5)
    expect(totals.get("b")).toBe(5)
    expect(totals.size).toBe(2)
  })
})

describe("stockCategoryLabel", () => {
  it("labels the categories the item form stores in Spanish", () => {
    expect(stockCategoryLabel("Drinks")).toBe("Bebidas")
    expect(stockCategoryLabel("Equipment")).toBe("Equipamiento")
  })

  it("labels the stats' bucket for sales without a category", () => {
    expect(stockCategoryLabel("Other")).toBe("Otros")
  })

  it("shows unknown categories as stored", () => {
    expect(stockCategoryLabel("Snacks")).toBe("Snacks")
  })
})

describe("effectivePrice", () => {
  it("uses the club's price when it has one", () => {
    expect(effectivePrice(3, 2.5)).toBe(3)
  })

  it("falls back to the default price", () => {
    expect(effectivePrice(null, 2.5)).toBe(2.5)
  })

  it("is null when neither is set", () => {
    expect(effectivePrice(null, null)).toBeNull()
  })

  it("keeps a club price of zero instead of falling back", () => {
    expect(effectivePrice(0, 2.5)).toBe(0)
  })
})

describe("withReturnedStock", () => {
  it("adds back what the earlier lines took, per product", () => {
    const stock = [
      { id: "a", name: "Water", stock: 2 },
      { id: "b", name: "Grip", stock: 0 },
    ]
    expect(
      withReturnedStock(stock, [
        { clubProductId: "a", quantity: 1 },
        { clubProductId: "a", quantity: 2 },
      ])
    ).toEqual([
      { id: "a", name: "Water", stock: 5 },
      { id: "b", name: "Grip", stock: 0 },
    ])
  })
})

describe("stockChanges", () => {
  it("takes stock for a new sale", () => {
    expect(stockChanges([], [{ clubProductId: "a", quantity: 3 }])).toEqual(
      new Map([["a", -3]])
    )
  })

  it("puts back what an edit removes and takes what it adds", () => {
    expect(
      stockChanges(
        [
          { clubProductId: "a", quantity: 3 },
          { clubProductId: "b", quantity: 1 },
        ],
        [
          { clubProductId: "a", quantity: 1 },
          { clubProductId: "c", quantity: 2 },
        ]
      )
    ).toEqual(
      new Map([
        ["a", 2],
        ["b", 1],
        ["c", -2],
      ])
    )
  })

  it("leaves out products whose total doesn't change", () => {
    expect(
      stockChanges(
        [{ clubProductId: "a", quantity: 2 }],
        [
          { clubProductId: "a", quantity: 1 },
          { clubProductId: "a", quantity: 1 },
        ]
      )
    ).toEqual(new Map())
  })
})
