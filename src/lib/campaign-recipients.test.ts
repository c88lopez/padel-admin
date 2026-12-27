import { describe, expect, it } from "vitest"
import {
  broadcastValues,
  channelCounts,
  missingClubValues,
  planRecipients,
  skipCounts,
} from "@/lib/campaign-recipients"
import type { CampaignCandidate } from "@/lib/campaign-recipients"
import { whatsappNumber } from "@/lib/whatsapp-numbers"

const person = (
  customerId: string,
  phone: string,
  consent: CampaignCandidate["consent"] = "opted_in",
  telegram: CampaignCandidate["telegram"] = null
): CampaignCandidate => ({
  customerId,
  name: customerId,
  phone,
  whatsapp: whatsappNumber(phone, "AR"),
  consent,
  telegram,
})

describe("planRecipients, on two channels", () => {
  it("sends on Telegram to linked customers, on WhatsApp to the rest", () => {
    const plan = planRecipients(
      [
        person("ana", "+54 9 11 2345 6789", "opted_in", {
          chatId: "42",
          consent: "opted_in",
        }),
        person("beto", "+54 9 11 4567 8901"),
      ],
      "marketing"
    )
    expect(plan.recipients.map((r) => [r.customerId, r.channel, r.to])).toEqual(
      [
        ["ana", "telegram", "42"],
        ["beto", "whatsapp", "5491145678901"],
      ]
    )
    expect(channelCounts(plan.recipients)).toEqual({
      whatsapp: 1,
      telegram: 1,
    })
  })

  it("keeps a chat's answer: no promotions on WhatsApp instead", () => {
    const plan = planRecipients(
      [
        person("ana", "+54 9 11 2345 6789", "opted_in", {
          chatId: "42",
          consent: "unknown",
        }),
      ],
      "marketing"
    )
    expect(plan.recipients).toEqual([])
    expect(plan.skipped.map((s) => s.reason)).toEqual(["noConsent"])
    // A service message still goes, on Telegram.
    expect(
      planRecipients(
        [person("ana", "", "unknown", { chatId: "42", consent: "unknown" })],
        "utility"
      ).recipients.map((r) => r.channel)
    ).toEqual(["telegram"])
  })

  it("reaches linked customers when WhatsApp can't send", () => {
    const candidates = [
      person("ana", "+54 9 11 2345 6789", "opted_in", {
        chatId: "42",
        consent: "opted_in",
      }),
      person("beto", "+54 9 11 4567 8901"),
    ]
    for (const availability of ["noNumber", "notApproved"] as const) {
      const plan = planRecipients(candidates, "utility", availability)
      expect(plan.recipients.map((r) => r.customerId)).toEqual(["ana"])
      expect(plan.skipped.map((s) => s.reason)).toEqual([availability])
    }
  })

  it("sends a family's chat one message", () => {
    const chat = { chatId: "42", consent: "opted_in" as const }
    const plan = planRecipients(
      [
        person("ana", "+54 9 11 2345 6789", "opted_in", chat),
        person("luis", "+54 9 11 9999 0000", "opted_in", chat),
      ],
      "utility"
    )
    expect(plan.recipients.map((r) => r.customerId)).toEqual(["ana"])
    expect(plan.skipped.map((s) => s.reason)).toEqual(["samePhone"])
  })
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

  it("fills only the recipient without a club", () => {
    expect(broadcastValues(null, "Lucía")).toEqual({ cliente: "Lucía" })
  })

  it("names the club values a template needs that are empty", () => {
    expect(
      missingClubValues(["cliente", "direccion", "telefono_club"], club)
    ).toEqual(["direccion"])
  })
})
