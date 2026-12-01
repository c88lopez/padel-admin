import { customType } from "drizzle-orm/pg-core"

// A Postgres `time` the app reads and writes as "HH:MM". Postgres returns
// "HH:MM:SS"; the seconds are always zero, so they're dropped.
export const timeOfDay = customType<{ data: string; driverData: string }>({
  dataType: () => "time",
  fromDriver: (value) => value.slice(0, 5),
})
