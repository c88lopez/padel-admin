// Groups a list of occurrences (classes, later reservations) so each series
// shows once, as in a calendar's list view. Pure: the caller says when an
// occurrence is over.

export interface SeriesOccurrence {
  id: string
  date: string // "YYYY-MM-DD"
  startTime: string // "HH:MM"
  series: { id: string } | null
}

export type SeriesGroup<T> =
  | { kind: "single"; item: T }
  | {
      kind: "series"
      seriesId: string
      // Every occurrence in the list, by date and time.
      items: T[]
      // The first one not over yet; null once the series is done.
      next: T | null
      // How many aren't over yet.
      remaining: number
      last: T
    }

function byStart(a: SeriesOccurrence, b: SeriesOccurrence): number {
  return a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)
}

// Where a group sits in the list: a series where its next occurrence would,
// a finished one where its last one was.
function anchor<T>(group: SeriesGroup<T>): T {
  if (group.kind === "single") return group.item
  return group.next ?? group.last
}

export function groupBySeries<T extends SeriesOccurrence>(
  items: T[],
  isOver: (item: T) => boolean
): SeriesGroup<T>[] {
  const singles: SeriesGroup<T>[] = []
  const bySeries = new Map<string, T[]>()
  for (const item of items) {
    if (!item.series) {
      singles.push({ kind: "single", item })
      continue
    }
    const list = bySeries.get(item.series.id)
    if (list) list.push(item)
    else bySeries.set(item.series.id, [item])
  }

  const series: SeriesGroup<T>[] = [...bySeries].map(([seriesId, list]) => {
    const sorted = [...list].sort(byStart)
    const upcoming = sorted.filter((item) => !isOver(item))
    return {
      kind: "series",
      seriesId,
      items: sorted,
      next: upcoming.at(0) ?? null,
      remaining: upcoming.length,
      last: sorted[sorted.length - 1],
    }
  })

  return [...singles, ...series].sort((a, b) => byStart(anchor(a), anchor(b)))
}
