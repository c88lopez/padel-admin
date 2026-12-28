import { describe, expect, it } from "vitest"
import {
  answerStatus,
  bookingDateText,
  confirmationLabel,
  confirmedReply,
  matchesConfirmation,
  refusalLabel,
} from "@/lib/reservation-confirmation"

describe("reservation confirmation", () => {
  it("names every status, and the ones nobody asked about", () => {
    expect(
      ([null, "pending", "confirmed", "declined"] as const).map(
        confirmationLabel
      )
    ).toEqual(["Sin pedir", "Pendiente", "Confirmada", "Rechazada"])
  })

  it("filters by status, by not asked, or not at all", () => {
    expect(matchesConfirmation(null, "all")).toBe(true)
    expect(matchesConfirmation(null, "notAsked")).toBe(true)
    expect(matchesConfirmation("pending", "notAsked")).toBe(false)
    expect(matchesConfirmation("declined", "declined")).toBe(true)
    expect(matchesConfirmation("confirmed", "declined")).toBe(false)
  })

  it("turns an answer into its status", () => {
    expect(answerStatus("confirm")).toBe("confirmed")
    expect(answerStatus("decline")).toBe("declined")
  })

  it("writes the date and the reply in Spanish", () => {
    expect(bookingDateText("2026-12-29")).toBe("martes 29 de diciembre")
    expect(
      confirmedReply({ date: "2026-12-29", startTime: "19:00", club: "Centro" })
    ).toBe(
      "¡Listo! Te esperamos el martes 29 de diciembre a las 19:00 en Centro."
    )
  })

  it("says why a booking can't be asked about", () => {
    expect(refusalLabel("optedOut")).toBe("Se dio de baja.")
    expect(refusalLabel("missingValues")).toContain("Configuración → General")
  })
})
