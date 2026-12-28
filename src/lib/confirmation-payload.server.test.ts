import { describe, expect, it } from "vitest"
import {
  confirmationPayload,
  parseConfirmationPayload,
  payloadMatches,
} from "@/lib/confirmation-payload.server"

const SECRET = "test-secret"
const booking = {
  id: "3f2a9c1e-7b4d-4e8a-9f10-2c3d4e5f6a7b",
  date: "2026-12-29",
  startTime: "19:00",
  customerId: "c1",
}
const parsed = (answer: "confirm" | "decline") => {
  const result = parseConfirmationPayload(
    confirmationPayload(answer, booking, SECRET)
  )
  if (!result) throw new Error("unreadable payload")
  return result
}

describe("confirmation payloads", () => {
  it("fit Telegram's 64 bytes and read back", () => {
    for (const answer of ["confirm", "decline"] as const) {
      expect(
        Buffer.byteLength(confirmationPayload(answer, booking, SECRET))
      ).toBeLessThanOrEqual(64)
      expect(parsed(answer)).toMatchObject({
        answer,
        reservationId: booking.id,
      })
      expect(payloadMatches(parsed(answer), booking, SECRET)).toBe(true)
    }
  })

  it("stop matching once the booking is moved or someone else's", () => {
    const p = parsed("confirm")
    for (const change of [
      { date: "2026-12-30" },
      { startTime: "20:00" },
      { customerId: "c2" },
      { customerId: null },
      { id: "other" },
    ])
      expect(payloadMatches(p, { ...booking, ...change }, SECRET)).toBe(false)
  })

  it("refuse another secret, or a confirm turned into a cancel", () => {
    const p = parsed("confirm")
    expect(payloadMatches(p, booking, "other")).toBe(false)
    expect(payloadMatches({ ...p, answer: "decline" }, booking, SECRET)).toBe(
      false
    )
  })

  it("ignore other buttons", () => {
    for (const other of [null, undefined, "", "consent:yes", "confirm:x:short"])
      expect(parseConfirmationPayload(other)).toBeNull()
  })
})
