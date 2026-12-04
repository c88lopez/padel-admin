import { describe, expect, it } from "vitest"
import {
  capacityValue,
  isCapacity,
  makeClassSchema,
  toClassFormValues,
} from "@/lib/class-form"

describe("isCapacity", () => {
  it("takes empty (no limit) and whole numbers from 1 to 500", () => {
    expect(isCapacity("")).toBe(true)
    expect(isCapacity("1")).toBe(true)
    expect(isCapacity("500")).toBe(true)
  })

  it("refuses zero, fractions, over 500 and non-numbers", () => {
    expect(isCapacity("0")).toBe(false)
    expect(isCapacity("2.5")).toBe(false)
    expect(isCapacity("501")).toBe(false)
    expect(isCapacity("abc")).toBe(false)
  })
})

describe("capacityValue", () => {
  it("shows no limit as empty", () => {
    expect(capacityValue(null)).toBe("")
    expect(capacityValue(undefined)).toBe("")
    expect(capacityValue(8)).toBe("8")
  })
})

describe("toClassFormValues", () => {
  it("turns a class into the form's strings and date", () => {
    expect(
      toClassFormValues({
        activityId: "a",
        coachId: null,
        spaceId: "s",
        date: "2026-03-04",
        startTime: "10:00",
        durationMinutes: 60,
        capacity: null,
      })
    ).toEqual({
      activityId: "a",
      coachId: "",
      spaceId: "s",
      date: new Date(2026, 2, 4),
      time: "10:00",
      duration: "60",
      capacity: "",
    })
  })
})

describe("makeClassSchema", () => {
  const schema = makeClassSchema()

  it("refuses a capacity out of range", () => {
    const result = schema.safeParse({
      activityId: "a",
      coachId: "c",
      spaceId: "s",
      date: new Date(),
      time: "10:00",
      duration: "60",
      capacity: "0",
    })
    expect(result.success).toBe(false)
  })
})
