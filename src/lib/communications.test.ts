import { describe, expect, it } from "vitest"
import {
  communicationsActive,
  resolveSender,
  whatsappNumber,
  DEFAULT_CLUB_COMMUNICATIONS,
  DEFAULT_ORGANIZATION_COMMUNICATIONS,
  receivesMarketing,
  receivesServiceMessages,
} from "@/lib/communications"

describe("communicationsActive", () => {
  it("needs both the organization and the club on", () => {
    expect(communicationsActive({ enabled: true }, { enabled: true })).toBe(
      true
    )
    expect(communicationsActive({ enabled: true }, { enabled: false })).toBe(
      false
    )
    expect(communicationsActive({ enabled: false }, { enabled: true })).toBe(
      false
    )
  })

  it("is off by default", () => {
    expect(
      communicationsActive(
        DEFAULT_ORGANIZATION_COMMUNICATIONS,
        DEFAULT_CLUB_COMMUNICATIONS
      )
    ).toBe(false)
  })
})

describe("consent", () => {
  it("sends promotions only to phones that said yes", () => {
    expect(receivesMarketing("opted_in")).toBe(true)
    expect(receivesMarketing("unknown")).toBe(false)
    expect(receivesMarketing("opted_out")).toBe(false)
  })

  it("sends reminders to every phone that didn't opt out", () => {
    expect(receivesServiceMessages("opted_in")).toBe(true)
    expect(receivesServiceMessages("unknown")).toBe(true)
    expect(receivesServiceMessages("opted_out")).toBe(false)
  })
})

describe("resolveSender", () => {
  const senders = { organization: "shared", club: "own" }

  it("uses the club's own number in club mode", () => {
    expect(resolveSender("club", senders)).toBe("own")
  })

  it("uses the organization's number otherwise", () => {
    expect(resolveSender("organization", senders)).toBe("shared")
  })

  it("has none when the chosen one isn't provisioned", () => {
    expect(resolveSender("club", { organization: "shared", club: null })).toBe(
      null
    )
    expect(
      resolveSender("organization", { organization: null, club: "own" })
    ).toBe(null)
  })
})

describe("whatsappNumber", () => {
  it("keeps an international number's digits", () => {
    expect(whatsappNumber("+54 9 11 2345-6789")).toBe("5491123456789")
  })

  it("refuses numbers too short or too long to be one", () => {
    expect(whatsappNumber("555-0101")).toBe(null)
    expect(whatsappNumber("")).toBe(null)
    expect(whatsappNumber("1234567890123456")).toBe(null)
  })
})
