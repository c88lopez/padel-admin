import { describe, expect, it } from "vitest"
import {
  broadcastSender,
  clubSender,
  latestConsent,
  receivesMarketing,
  receivesServiceMessages,
} from "@/lib/communications"

const shared = { id: "all", clubId: null }
const ofA = { id: "a1", clubId: "a" }
const ofB = { id: "b1", clubId: "b" }

describe("clubSender", () => {
  it("prefers the club's own number, then the one for every club", () => {
    expect(clubSender([shared, ofA], "a")).toBe(ofA)
    expect(clubSender([shared, ofA], "b")).toBe(shared)
    expect(clubSender([ofA], "b")).toBeNull()
  })
})

describe("broadcastSender", () => {
  const none = { clubId: null, senderId: null }

  it("uses the only number, whichever club it's about", () => {
    expect(broadcastSender([], none)).toBeNull()
    expect(broadcastSender([ofA], { ...none, clubId: "b" })).toBe(ofA)
  })

  it("follows the club it's about over the one picked", () => {
    expect(
      broadcastSender([shared, ofA, ofB], { clubId: "a", senderId: "b1" })
    ).toBe(ofA)
  })

  it("else takes the one picked, or the one for every club", () => {
    expect(broadcastSender([ofA, ofB], { ...none, senderId: "b1" })).toBe(ofB)
    expect(broadcastSender([ofA, shared], none)).toBe(shared)
    expect(broadcastSender([ofA, ofB], none)).toBeNull()
    expect(broadcastSender([ofA, shared], { ...none, senderId: "x" })).toBe(
      null
    )
    expect(broadcastSender([ofA, ofB], { clubId: "c", senderId: "a1" })).toBe(
      ofA
    )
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

describe("latestConsent", () => {
  const at = (iso: string) => new Date(iso)

  it("is unknown with no answer", () => {
    expect(latestConsent([])).toBe("unknown")
  })

  it("takes the latest decision across the phone's keys", () => {
    expect(
      latestConsent([
        { consent: "opted_out", consentChangedAt: at("2026-12-01T10:00:00Z") },
        { consent: "opted_in", consentChangedAt: at("2026-12-02T10:00:00Z") },
      ])
    ).toBe("opted_in")
    expect(
      latestConsent([
        { consent: "opted_in", consentChangedAt: at("2026-12-03T10:00:00Z") },
        { consent: "opted_out", consentChangedAt: at("2026-12-04T10:00:00Z") },
      ])
    ).toBe("opted_out")
  })
})
