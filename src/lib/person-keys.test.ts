import { describe, expect, it } from "vitest"
import { hasPhoneDigits, phoneKey } from "./person-keys"

describe("phoneKey", () => {
  it("keeps only the digits", () => {
    expect(phoneKey("+54 9 11 1234-5678")).toBe("5491112345678")
    expect(phoneKey("(011) 4.555.0000")).toBe("01145550000")
  })

  it("makes differently written numbers equal", () => {
    expect(phoneKey("+54 11 1234-5678")).toBe(phoneKey("541112345678"))
  })

  it("is empty without digits", () => {
    expect(phoneKey("")).toBe("")
    expect(phoneKey("sin teléfono")).toBe("")
  })
})

describe("hasPhoneDigits", () => {
  it("needs at least one digit", () => {
    expect(hasPhoneDigits("+54 9 11")).toBe(true)
    expect(hasPhoneDigits(" - ")).toBe(false)
  })
})
