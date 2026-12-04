import { describe, expect, it } from "vitest"
import { groupScheduleByDate } from "./player-schedule"
import type { ScheduleItem } from "./player-schedule"

function item(over: Partial<ScheduleItem>): ScheduleItem {
  return {
    kind: "reservation",
    id: "id",
    clubName: "Club",
    date: "2027-03-01",
    startTime: "10:00",
    durationMinutes: 60,
    spaceName: "Pista 1",
    activityName: null,
    coachName: null,
    ...over,
  }
}

describe("groupScheduleByDate", () => {
  it("groups by day in order, each day by time then club", () => {
    const late = item({ id: "late", date: "2027-03-02", startTime: "09:00" })
    const northTen = item({ id: "n10", clubName: "North", startTime: "10:00" })
    const centerTen = item({
      id: "c10",
      clubName: "Centro",
      startTime: "10:00",
    })
    const nine = item({ id: "9", startTime: "09:00" })
    expect(
      groupScheduleByDate([late, northTen, centerTen, nine]).map((d) => [
        d.date,
        d.items.map((i) => i.id),
      ])
    ).toEqual([
      ["2027-03-01", ["9", "c10", "n10"]],
      ["2027-03-02", ["late"]],
    ])
  })

  it("returns no days for no items", () => {
    expect(groupScheduleByDate([])).toEqual([])
  })
})
