import { describe, expect, it } from "vitest"
import {
  broadcastValues,
  missingClubValues,
  planRecipients,
  skipCounts,
} from "@/lib/campaign-recipients"
import type { CampaignCandidate } from "@/lib/campaign-recipients"
import { whatsappNumber } from "@/lib/whatsapp-numbers"

const person = (
  customerId: string,
  phone: string,
  consent: CampaignCandidate["consent"] = "opted_in"
): CampaignCandidate => ({
  customerId,
  name: customerId,
  phone,
  whatsapp: whatsappNumber(phone, "AR"),
  consent,
})

describe("planRecipients", () => {
  it("sends promotions only to phones that opted in", () => {
    const plan = planRecipients(
      [
        person("ana", "+54 9 11 2345 6789"),
        person("beto", "+54 9 11 4567 8901", "unknown"),
        person("caro", "+54 9 11 6789 0123", "opted_out"),
      ],
      "marketing"
    )
    expect(plan.recipients.map((r) => r.customerId)).toEqual(["ana"])
    expect(plan.recipients[0].to).toBe("5491123456789")
    expect(plan.skipped).toEqual([
      { customerId: "beto", name: "beto", reason: "noConsent" },
      { customerId: "caro", name: "caro", reason: "optedOut" },
    ])
  })

  it("sends service messages to everyone who didn't opt out", () => {
    const plan = planRecipients(
      [
        person("ana", "+54 9 11 2345 6789", "unknown"),
        person("caro", "+54 9 11 6789 0123", "opted_out"),
      ],
      "utility"
    )
    expect(plan.recipients.map((r) => r.customerId)).toEqual(["ana"])
    expect(plan.skipped.map((s) => s.reason)).toEqual(["optedOut"])
  })

  it("skips phones that can't be WhatsApp numbers", () => {
    const plan = planRecipients(
      [person("ana", ""), person("beto", "555-0101")],
      "utility"
    )
    expect(plan.recipients).toEqual([])
    expect(plan.skipped.map((s) => s.reason)).toEqual(["noPhone", "noPhone"])
  })

  it("counts a customer picked twice once", () => {
    const ana = person("ana", "+54 9 11 2345 6789")
    const plan = planRecipients([ana, ana], "marketing")
    expect(plan.recipients).toHaveLength(1)
    expect(plan.skipped).toEqual([])
  })

  it("sends a shared phone one message, to the first of the family", () => {
    const plan = planRecipients(
      [person("mamá", "+54 9 11 2345 6789"), person("hijo", "11 2345 6789")],
      "marketing"
    )
    expect(plan.recipients.map((r) => r.customerId)).toEqual(["mamá"])
    expect(plan.skipped).toEqual([
      { customerId: "hijo", name: "hijo", reason: "samePhone" },
    ])
  })
})

describe("skipCounts", () => {
  it("counts by reason", () => {
    expect(
      skipCounts([
        { customerId: "a", name: "a", reason: "noPhone" },
        { customerId: "b", name: "b", reason: "noPhone" },
        { customerId: "c", name: "c", reason: "optedOut" },
      ])
    ).toEqual({ noPhone: 2, optedOut: 1 })
  })
})

describe("broadcast values", () => {
  const club = { name: "Club Centro", address: "", phone: " +54 11 5555 " }

  it("fills the variables from the club and the recipient", () => {
    expect(broadcastValues(club, " Lucía ")).toEqual({
      cliente: "Lucía",
      club: "Club Centro",
      direccion: "",
      telefono_club: "+54 11 5555",
    })
  })

  it("names the club values a template needs that are empty", () => {
    expect(
      missingClubValues(["cliente", "direccion", "telefono_club"], club)
    ).toEqual(["direccion"])
  })
})
