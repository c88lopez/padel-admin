import { describe, expect, it } from "vitest"
import {
  answerStatus,
  bookingDateText,
  canAskToConfirm,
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

  it("can be asked for until the booking starts, if there's a customer", () => {
    const booking = {
      hasCustomer: true,
      date: "2026-12-16",
      startTime: "19:00",
      durationMinutes: 90,
    }
    const at = (time: string) => new Date(`2026-12-16T${time}:00`)
    expect(canAskToConfirm(booking, at("18:59"))).toBe(true)
    // Being played: the server refuses it from the start on.
    expect(canAskToConfirm(booking, at("19:00"))).toBe(false)
    expect(canAskToConfirm(booking, at("19:30"))).toBe(false)
    expect(canAskToConfirm(booking, at("21:00"))).toBe(false)
    expect(
      canAskToConfirm({ ...booking, hasCustomer: false }, at("12:00"))
    ).toBe(false)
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
