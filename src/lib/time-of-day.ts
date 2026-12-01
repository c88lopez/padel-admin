// A wall-clock time "HH:MM", 00:00–23:59: the format start times are entered,
// stored and compared in.
export const TIME_OF_DAY_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function isTimeOfDay(value: string): boolean {
  return TIME_OF_DAY_RE.test(value)
}
