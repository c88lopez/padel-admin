// A Player's upcoming classes and bookings, across the organization's clubs.
// Pure, so the ordering and grouping are testable apart from the queries.

// How far ahead the schedule looks: series fill a year ahead, which would
// bury the next few weeks.
export const PLAYER_SCHEDULE_DAYS = 60

export interface ScheduleItem {
  kind: "reservation" | "class"
  id: string
  clubName: string
  // "YYYY-MM-DD" and "HH:MM", in the club's wall-clock time.
  date: string
  startTime: string
  durationMinutes: number
  // The space's display name ("Pista 1", "Sala 1").
  spaceName: string
  // The activity's name, for a class.
  activityName: string | null
  coachName: string | null
}

/** Days in order, each with its items by start time, then club. */
export function groupScheduleByDate(
  items: readonly ScheduleItem[]
): { date: string; items: ScheduleItem[] }[] {
  const sorted = [...items].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.startTime.localeCompare(b.startTime) ||
      a.clubName.localeCompare(b.clubName)
  )
  const days: { date: string; items: ScheduleItem[] }[] = []
  for (const item of sorted) {
    const last = days.at(-1)
    if (last?.date === item.date) last.items.push(item)
    else days.push({ date: item.date, items: [item] })
  }
  return days
}
