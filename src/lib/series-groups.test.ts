import { describe, expect, it } from "vitest"
import { groupBySeries } from "./series-groups"
import type { SeriesOccurrence } from "./series-groups"

function item(
  id: string,
  date: string,
  seriesId: string | null = null,
  startTime = "10:00"
): SeriesOccurrence {
  return { id, date, startTime, series: seriesId ? { id: seriesId } : null }
}

// Over when before 2026-12-03.
const isOver = (o: SeriesOccurrence) => o.date < "2026-12-03"

describe("groupBySeries", () => {
  it("passes one-off items through", () => {
    const a = item("a", "2026-12-05")
    expect(groupBySeries([a], isOver)).toEqual([{ kind: "single", item: a }])
  })

  it("groups a series' occurrences by date", () => {
    const b = item("b", "2026-12-10", "s")
    const a = item("a", "2026-12-03", "s")
    const [group] = groupBySeries([b, a], isOver)
    expect(group).toEqual({
      kind: "series",
      seriesId: "s",
      items: [a, b],
      next: a,
      remaining: 2,
      last: b,
    })
  })

  it("skips occurrences that are over for the next one", () => {
    const past = item("p", "2026-11-26", "s")
    const next = item("n", "2026-12-03", "s")
    const [group] = groupBySeries([past, next], isOver)
    expect(group).toMatchObject({ next, remaining: 1 })
  })

  it("has no next once every occurrence is over", () => {
    const a = item("a", "2026-11-19", "s")
    const b = item("b", "2026-11-26", "s")
    const [group] = groupBySeries([a, b], isOver)
    expect(group).toMatchObject({ next: null, remaining: 0, last: b })
  })

  it("orders series by their next occurrence among one-offs", () => {
    const groups = groupBySeries(
      [
        item("s1-past", "2026-11-01", "s1"),
        item("s1-next", "2026-12-20", "s1"),
        item("one", "2026-12-10"),
        item("s2-next", "2026-12-04", "s2"),
        item("done", "2026-11-15", "s3"),
      ],
      isOver
    )
    expect(
      groups.map((g) => (g.kind === "single" ? g.item.id : g.seriesId))
    ).toEqual(["s3", "s2", "one", "s1"])
  })

  it("breaks same-day ties by start time", () => {
    const groups = groupBySeries(
      [item("late", "2026-12-05", null, "18:00"), item("early", "2026-12-05")],
      isOver
    )
    expect(groups.map((g) => g.kind === "single" && g.item.id)).toEqual([
      "early",
      "late",
    ])
  })
})
