import { describe, expect, it } from "vitest"
import { isTimeOfDay } from "./time-of-day"

describe("isTimeOfDay", () => {
  it("accepts times from 00:00 to 23:59", () => {
    expect(isTimeOfDay("00:00")).toBe(true)
    expect(isTimeOfDay("09:30")).toBe(true)
    expect(isTimeOfDay("23:59")).toBe(true)
  })

  it("rejects out-of-range hours and minutes", () => {
    expect(isTimeOfDay("24:00")).toBe(false)
    expect(isTimeOfDay("25:99")).toBe(false)
    expect(isTimeOfDay("12:60")).toBe(false)
  })

  it("rejects other formats", () => {
    expect(isTimeOfDay("9:30")).toBe(false)
    expect(isTimeOfDay("09:30:00")).toBe(false)
    expect(isTimeOfDay("")).toBe(false)
  })
})
