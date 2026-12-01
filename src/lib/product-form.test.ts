import { describe, expect, it } from "vitest"
import {
  clubPayload,
  isOptionalMoney,
  moneyValue,
  parseOptionalMoney,
  productPayload,
} from "./product-form"

describe("isOptionalMoney", () => {
  it("accepts empty, zero and positive amounts", () => {
    expect(isOptionalMoney("")).toBe(true)
    expect(isOptionalMoney("  ")).toBe(true)
    expect(isOptionalMoney("0")).toBe(true)
    expect(isOptionalMoney("2.5")).toBe(true)
  })

  it("rejects negative amounts and text", () => {
    expect(isOptionalMoney("-1")).toBe(false)
    expect(isOptionalMoney("abc")).toBe(false)
  })

  it("accepts up to the largest amount the database holds", () => {
    expect(isOptionalMoney("99999999.99")).toBe(true)
    expect(isOptionalMoney("100000000")).toBe(false)
  })
})

describe("moneyValue / parseOptionalMoney", () => {
  it("round-trips an amount and an empty field", () => {
    expect(moneyValue(3.5)).toBe("3.5")
    expect(moneyValue(null)).toBe("")
    expect(parseOptionalMoney("3.5")).toBe(3.5)
    expect(parseOptionalMoney("")).toBeNull()
  })

  it("keeps a price of zero", () => {
    expect(moneyValue(0)).toBe("0")
    expect(parseOptionalMoney("0")).toBe(0)
  })
})

describe("payloads", () => {
  it("turns the shared fields into the server's shape", () => {
    expect(
      productPayload({
        name: " Grip ",
        category: "Accessories",
        cost: "",
        defaultPrice: "4.5",
      })
    ).toEqual({ name: "Grip", category: "Accessories", cost: null, price: 4.5 })
  })

  it("leaves the club's price empty to use the default", () => {
    expect(clubPayload({ price: "", stock: 3, lowStockThreshold: 1 })).toEqual({
      price: null,
      stock: 3,
      lowStockThreshold: 1,
    })
  })
})
