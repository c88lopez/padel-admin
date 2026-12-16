import { describe, expect, it } from "vitest"
import {
  communicationsActive,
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
