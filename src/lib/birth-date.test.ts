import { describe, expect, it } from "vitest"
import { ageOn, birthDateRange, isValidBirthDate } from "./birth-date"

const today = new Date(2026, 11, 1) // 2026-12-01

describe("ageOn", () => {
  it("counts whole years, turning a year older on the birthday", () => {
    expect(ageOn("1990-12-02", today)).toBe(35)
    expect(ageOn("1990-12-01", today)).toBe(36)
    expect(ageOn("1990-11-30", today)).toBe(36)
  })

  it("is zero for someone born this year", () => {
    expect(ageOn("2026-06-15", today)).toBe(0)
  })
})

describe("isValidBirthDate", () => {
  it("accepts real dates from 1900 up to today", () => {
    expect(isValidBirthDate("1900-01-01", today)).toBe(true)
    expect(isValidBirthDate("1990-05-15", today)).toBe(true)
    expect(isValidBirthDate("2026-12-01", today)).toBe(true)
  })

  it("rejects future dates and dates before 1900", () => {
    expect(isValidBirthDate("2026-12-02", today)).toBe(false)
    expect(isValidBirthDate("1899-12-31", today)).toBe(false)
  })

  it("rejects impossible dates and other formats", () => {
    expect(isValidBirthDate("2023-02-30", today)).toBe(false)
    expect(isValidBirthDate("1990-13-01", today)).toBe(false)
    expect(isValidBirthDate("15/05/1990", today)).toBe(false)
    expect(isValidBirthDate("", today)).toBe(false)
  })
})

describe("birthDateRange", () => {
  it("leaves both ends open without ages", () => {
    expect(birthDateRange(today)).toEqual({
      earliest: undefined,
      latest: undefined,
    })
  })

  it("bounds the birth dates of people aged minAge to maxAge", () => {
    const { earliest, latest } = birthDateRange(today, 30, 40)
    expect(latest).toBe("1996-12-01")
    expect(earliest).toBe("1985-12-02")
    // The ends are exactly the ages asked for, and one day past is not.
    expect(ageOn(latest!, today)).toBe(30)
    expect(ageOn("1996-12-02", today)).toBe(29)
    expect(ageOn(earliest!, today)).toBe(40)
    expect(ageOn("1985-12-01", today)).toBe(41)
  })

  it("handles a leap-day today", () => {
    const leapDay = new Date(2028, 1, 29)
    const { latest } = birthDateRange(leapDay, 18)
    expect(ageOn(latest!, leapDay)).toBe(18)
  })
})
