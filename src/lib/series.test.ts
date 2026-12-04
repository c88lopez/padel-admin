import { describe, expect, it } from "vitest"
import { AppError } from "@/lib/errors"
import type { RecurrenceRule } from "@/lib/recurrence"
import {
  assertSeriesSize,
  occurrenceEnded,
  planReconcile,
  planScopedDelete,
  ruleColumns,
  scopedOccurrences,
  seriesClosedError,
  seriesConflictsError,
  seriesHorizon,
  seriesRule,
} from "./series"

describe("seriesHorizon", () => {
  it("is 12 months from today", () => {
    expect(seriesHorizon("2026-12-03")).toBe("2027-12-03")
  })
})

describe("seriesRule / ruleColumns", () => {
  const rule: RecurrenceRule = {
    frequency: "weekly",
    interval: 2,
    weekdays: [1, 3],
    monthlyBy: null,
    startDate: "2026-12-07",
    until: null,
    count: 10,
    exdates: ["2026-12-21"],
  }

  it("spells the rule out as columns", () => {
    expect(ruleColumns(rule)).toEqual({
      frequency: "weekly",
      repeatInterval: 2,
      weekdays: [1, 3],
      monthlyBy: null,
      startDate: "2026-12-07",
      until: null,
      occurrenceCount: 10,
      exdates: ["2026-12-21"],
    })
  })

  it("reads the same rule back", () => {
    expect(seriesRule(ruleColumns(rule))).toEqual(rule)
  })
})

describe("seriesConflictsError", () => {
  it("names up to three dates", () => {
    const err = seriesConflictsError("class", ["2026-12-07", "2026-12-14"])
    expect(err.code).toBe("errors.class.seriesConflicts")
    expect(err.message).toContain("el 2026-12-07, 2026-12-14.")
    expect(err.params).toEqual({
      dates: "2026-12-07, 2026-12-14",
      all: "2026-12-07,2026-12-14",
    })
  })

  it("counts the rest, and lists them all for the drawer", () => {
    const dates = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]
    const err = seriesConflictsError("class", dates)
    expect(err.code).toBe("errors.class.seriesConflictsMore")
    expect(err.message).toContain("y 1 fechas más")
    expect(err.params).toMatchObject({ count: 1, all: dates.join(",") })
  })
})

describe("seriesClosedError", () => {
  it("names the closed dates under the kind's code", () => {
    const err = seriesClosedError("reservation", ["2026-12-06"])
    expect(err.code).toBe("errors.reservation.seriesClosed")
    expect(err.message).toContain(
      "El club está cerrado a esa hora el 2026-12-06. Omite esas fechas, o elige otra hora."
    )
    expect(err.params).toEqual({ dates: "2026-12-06", all: "2026-12-06" })
  })

  it("counts the rest", () => {
    const dates = ["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"]
    expect(seriesClosedError("reservation", dates)).toMatchObject({
      code: "errors.reservation.seriesClosedMore",
      params: { count: 1, all: dates.join(",") },
    })
  })
})

describe("assertSeriesSize", () => {
  it("refuses a rule with no dates", () => {
    expect(() => assertSeriesSize("class", [])).toThrow(
      expect.objectContaining({ code: "errors.class.seriesEmpty" })
    )
  })

  it("refuses more than 400 at once, naming what they are", () => {
    const dates = Array.from({ length: 401 }, () => "2026-12-07")
    let thrown: unknown
    try {
      assertSeriesSize("class", dates)
    } catch (err) {
      thrown = err
    }
    expect(thrown).toBeInstanceOf(AppError)
    expect(thrown).toMatchObject({ code: "errors.class.seriesTooLong" })
    expect((thrown as AppError).message).toContain("400 clases")
  })

  it("accepts up to 400", () => {
    expect(() =>
      assertSeriesSize(
        "class",
        Array.from({ length: 400 }, () => "2026-12-07")
      )
    ).not.toThrow()
  })
})

describe("occurrenceEnded", () => {
  const now = { date: "2026-06-15", time: "11:30" }

  it("is over once its end has passed", () => {
    expect(occurrenceEnded("2026-06-15", "10:00", 90, now)).toBe(true)
    expect(occurrenceEnded("2026-06-15", "10:00", 91, now)).toBe(false)
    expect(occurrenceEnded("2026-06-14", "20:00", 60, now)).toBe(true)
    expect(occurrenceEnded("2026-06-16", "08:00", 60, now)).toBe(false)
  })

  it("handles one that runs past midnight", () => {
    expect(
      occurrenceEnded("2026-06-14", "23:00", 120, {
        date: "2026-06-15",
        time: "00:30",
      })
    ).toBe(false)
    expect(
      occurrenceEnded("2026-06-14", "23:00", 120, {
        date: "2026-06-15",
        time: "01:00",
      })
    ).toBe(true)
  })
})

describe("scopedOccurrences", () => {
  const occ = (id: string, seriesDate: string, date = seriesDate) => ({
    id,
    seriesDate,
    date,
    startTime: "10:00",
    durationMinutes: 60,
  })
  const list = [
    occ("a", "2026-06-08"),
    occ("b", "2026-06-15"),
    // Moved on its own to before b's series date.
    occ("c", "2026-06-22", "2026-06-14"),
  ]
  const now = { date: "2026-06-15", time: "10:30" }

  it("takes this one and later ones by series date for following", () => {
    expect(
      scopedOccurrences(list, list[1], "following", now).map((o) => o.id)
    ).toEqual(["b", "c"])
  })

  it("takes every one not over yet for all", () => {
    expect(
      scopedOccurrences(list, list[1], "all", now).map((o) => o.id)
    ).toEqual(["b"])
  })
})

describe("planScopedDelete", () => {
  const occ = (id: string, seriesDate: string) => ({
    id,
    seriesDate,
    date: seriesDate,
    startTime: "10:00",
    durationMinutes: 60,
  })
  const list = [
    occ("a", "2026-06-08"),
    occ("b", "2026-06-15"),
    occ("c", "2026-06-22"),
  ]
  const now = { date: "2026-06-15", time: "10:30" }

  it("ends the series the day before for following", () => {
    const plan = planScopedDelete(list, list[1], "following", now)
    expect(plan.remove.map((o) => o.id)).toEqual(["b", "c"])
    expect(plan.until).toBe("2026-06-14")
  })

  it("ends it on the last one it keeps for all", () => {
    // a is over and stays; b hasn't ended yet, so it goes.
    const plan = planScopedDelete(list, list[2], "all", now)
    expect(plan.remove.map((o) => o.id)).toEqual(["b", "c"])
    expect(plan.until).toBe("2026-06-08")
  })

  it("deletes the series when it keeps none", () => {
    const plan = planScopedDelete(list, list[0], "following", now)
    expect(plan.remove).toHaveLength(3)
    expect(plan.until).toBeNull()
  })
})

describe("planReconcile", () => {
  const ref = (id: string, seriesDate: string, date = seriesDate) => ({
    id,
    seriesDate,
    date,
    attendeeCount: 1,
  })

  it("keeps occurrences on surviving dates, removes the rest, adds new ones", () => {
    const plan = planReconcile(
      [ref("a", "2026-03-02"), ref("b", "2026-03-09"), ref("c", "2026-03-16")],
      ["2026-03-02", "2026-03-16", "2026-03-30"],
      0
    )
    expect(plan.keep).toEqual([
      { id: "a", seriesDate: "2026-03-02", date: "2026-03-02" },
      { id: "c", seriesDate: "2026-03-16", date: "2026-03-16" },
    ])
    expect(plan.remove.map((c) => c.id)).toEqual(["b"])
    expect(plan.add).toEqual(["2026-03-30"])
  })

  it("returns removed occurrences whole, with their own fields", () => {
    const plan = planReconcile([ref("a", "2026-03-02")], [], 0)
    expect(plan.remove).toEqual([ref("a", "2026-03-02")])
  })

  it("moves occurrences with the series, keeping a moved one's offset", () => {
    const plan = planReconcile(
      [ref("a", "2026-03-02"), ref("b", "2026-03-09", "2026-03-10")],
      ["2026-03-03", "2026-03-10"],
      1
    )
    expect(plan.keep).toEqual([
      { id: "a", seriesDate: "2026-03-03", date: "2026-03-03" },
      { id: "b", seriesDate: "2026-03-10", date: "2026-03-11" },
    ])
    expect(plan.remove).toEqual([])
    expect(plan.add).toEqual([])
  })
})
