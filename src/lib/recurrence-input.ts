import { z } from "zod"
import { monthlyOptions } from "@/lib/recurrence"

// Validates a recurrence rule from the drawers (see RecurrenceRule), for the
// server functions of every series.

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const recurrenceRuleInput = z
  .object({
    frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1).max(99),
    weekdays: z
      .array(
        z.union([
          z.literal(1),
          z.literal(2),
          z.literal(3),
          z.literal(4),
          z.literal(5),
          z.literal(6),
          z.literal(7),
        ])
      )
      .max(7),
    monthlyBy: z
      .enum(["day_of_month", "weekday_of_month", "last_weekday_of_month"])
      .nullable(),
    startDate: isoDate,
    until: isoDate.nullable(),
    count: z.number().int().min(1).max(1000).nullable(),
    exdates: z.array(isoDate).max(400),
  })
  .refine((r) => r.until === null || r.count === null)
  .refine((r) => r.until === null || r.until >= r.startDate)
  .refine((r) => r.frequency === "weekly" || r.weekdays.length === 0)
  .refine(
    (r) =>
      r.monthlyBy === null ||
      (r.frequency === "monthly" &&
        monthlyOptions(r.startDate).includes(r.monthlyBy))
  )
