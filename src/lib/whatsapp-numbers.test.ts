import { describe, expect, it } from "vitest"
import { whatsappNumber } from "@/lib/whatsapp-numbers"

describe("whatsappNumber", () => {
  it("keeps an international number's digits", () => {
    expect(whatsappNumber("+34 612 345 678", "AR")).toBe("34612345678")
    expect(whatsappNumber("+598 99 123 456", "AR")).toBe("59899123456")
  })

  it("reads a local number in the organization's country", () => {
    expect(whatsappNumber("099 123 456", "UY")).toBe("59899123456")
    expect(whatsappNumber("612 345 678", "ES")).toBe("34612345678")
  })

  it("gives Argentine numbers WhatsApp's mobile 9", () => {
    for (const phone of [
      "+54 9 11 2345-6789",
      "+54 11 2345 6789",
      "11 2345 6789",
      "011 15 2345-6789",
      "0054 9 11 2345 6789",
    ])
      expect(whatsappNumber(phone, "AR")).toBe("5491123456789")
    expect(whatsappNumber("351 15 555 1234", "AR")).toBe("5493515551234")
  })

  it("never sends a local number to another country", () => {
    // Read as Argentine, not as a +1 number.
    expect(whatsappNumber("11 2345 6789", "AR")).not.toBe("1123456789")
  })

  it("refuses phones that aren't valid numbers", () => {
    expect(whatsappNumber("555-0101", "AR")).toBe(null)
    expect(whatsappNumber("", "AR")).toBe(null)
    expect(whatsappNumber("hola", "AR")).toBe(null)
  })
})
