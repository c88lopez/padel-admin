import { describe, expect, it } from "vitest"
import {
  bookedText,
  offerStands,
  offerText,
  sameBooking,
  untoldBookingText,
} from "@/lib/assistant-booking"

const offer = {
  clubId: "c1",
  activityId: "a1",
  date: "2026-12-16",
  startTime: "19:00",
  durationMinutes: 90,
  customerId: "ana",
  offeredAt: "2026-12-15T12:00:00.000Z",
}

describe("assistant bookings", () => {
  it("lets only a later, recent message of the same customer accept", () => {
    const at = (iso: string) => new Date(iso)
    expect(offerStands(offer, "ana", at("2026-12-15T12:00:01Z"))).toBe(true)
    // Written before the offer reached them.
    expect(offerStands(offer, "ana", at("2026-12-15T12:00:00Z"))).toBe(false)
    expect(offerStands(offer, "ana", at("2026-12-15T11:59:00Z"))).toBe(false)
    expect(offerStands(offer, "ana", at("2026-12-16T12:00:01Z"))).toBe(false)
    expect(offerStands(offer, "eva", at("2026-12-15T12:01:00Z"))).toBe(false)
    expect(offerStands(null, "ana", at("2026-12-15T12:01:00Z"))).toBe(false)
  })

  it("tells bookings apart by any of their details", () => {
    expect(sameBooking(offer, { ...offer })).toBe(true)
    for (const other of [
      { clubId: "c2" },
      { activityId: "a2" },
      { date: "2026-12-17" },
      { startTime: "20:00" },
      { durationMinutes: 60 },
    ])
      expect(sameBooking(offer, { ...offer, ...other })).toBe(false)
  })

  it("names the club, day, time and length in every text", () => {
    const booking = { ...offer, club: "Sede Norte", activity: "Pádel" }
    const details =
      "Pádel en Sede Norte, el miércoles 16 de diciembre a las 19:00 (1,5 horas)"
    expect(offerText(booking)).toContain(details)
    expect(offerText(booking)).toContain("¿Te lo reservo?")
    expect(bookedText({ ...booking, space: "Pista 2" })).toContain(
      `${details}, Pista 2`
    )
    expect(untoldBookingText(booking)).toContain(details)
  })
})
