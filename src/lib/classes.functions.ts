import { createServerFn } from "@tanstack/react-start"
import { asc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { TIME_OF_DAY_RE } from "@/lib/time-of-day"
import { db } from "@/db"
import {
  classSeries,
  coach,
  coachClass,
  coachClassAttendee,
  customer,
  space,
} from "@/db/schema"
import { currentClubId, requireClassWriter } from "@/lib/auth.server"
import {
  assertAssignsOwnCoach,
  assertOwnsClasses,
} from "@/lib/class-access.server"
import { createClassRecord, updateClassRecord } from "@/lib/classes.server"
import {
  createClassSeriesRecord,
  fillSeriesAhead,
} from "@/lib/class-series.server"
import { seriesRule } from "@/lib/series"
import {
  deleteClassRecord,
  updateClassSeriesRecord,
} from "@/lib/class-series-edit.server"
import {
  addAttendeeRecord,
  addSeriesAttendeeRecord,
  listAttendeeRecords,
  removeAttendeeRecord,
  removeSeriesAttendeeRecord,
} from "@/lib/class-attendees.server"
import { isoDate, recurrenceRuleInput } from "@/lib/recurrence-input"
import type { RecurrenceRule } from "@/lib/recurrence"

export type { AttendeeRecord } from "@/lib/class-attendees.server"
export type {
  SeriesEditResult,
  SeriesScope,
} from "@/lib/class-series-edit.server"

const classInput = z.object({
  coachId: z.string().min(1),
  spaceId: z.string().min(1),
  date: isoDate,
  startTime: z.string().regex(TIME_OF_DAY_RE),
  durationMinutes: z.coerce.number().int().min(15).max(360),
  // See ClassInput (classes.server.ts).
  capacity: z.coerce.number().int().min(1).max(500).nullable().optional(),
})

const classSeriesInput = classInput
  .omit({ date: true })
  .extend({ rule: recurrenceRuleInput })

export interface ClassAttendeeName {
  id: string
  name: string
}

export interface ClassRecord {
  id: string
  coachId: string | null
  coachName: string
  activityId: string
  spaceId: string
  spaceName: string
  spaceType: string
  spaceNumber: number
  date: string
  startTime: string
  durationMinutes: number
  capacity: number | null
  attendeeCount: number
  // Who signed up, in sign-up order (the list's hover shows them).
  attendees: ClassAttendeeName[]
  // The series the class belongs to; null for a one-off class.
  series: { id: string; rule: RecurrenceRule } | null
}

export const listClasses = createServerFn({ method: "GET" }).handler(
  async (): Promise<ClassRecord[]> => {
    const clubId = await currentClubId()
    await fillSeriesAhead(clubId)
    const rows = await db
      .select({
        id: coachClass.id,
        coachId: coachClass.coachId,
        coachName: coach.name,
        activityId: coachClass.activityId,
        spaceId: coachClass.spaceId,
        spaceName: space.name,
        spaceType: space.type,
        spaceNumber: space.sortOrder,
        date: coachClass.date,
        startTime: coachClass.startTime,
        durationMinutes: coachClass.durationMinutes,
        capacity: coachClass.capacity,
        attendees: sql<ClassAttendeeName[]>`(
          select coalesce(
            json_agg(
              json_build_object('id', ${customer.id}, 'name', ${customer.fullName})
              order by ${coachClassAttendee.createdAt}
            ),
            '[]'
          )
          from ${coachClassAttendee}
          join ${customer} on ${customer.id} = ${coachClassAttendee.customerId}
          where ${coachClassAttendee.coachClassId} = ${coachClass.id}
        )`,
        series: classSeries,
      })
      .from(coachClass)
      .innerJoin(space, eq(coachClass.spaceId, space.id))
      .leftJoin(coach, eq(coachClass.coachId, coach.id))
      .leftJoin(classSeries, eq(coachClass.seriesId, classSeries.id))
      .where(eq(coachClass.clubId, clubId))
      .orderBy(asc(coachClass.date), asc(coachClass.startTime))

    return rows.map(({ series, ...row }) => ({
      ...row,
      coachName: row.coachName ?? "—",
      attendeeCount: row.attendees.length,
      series: series && { id: series.id, rule: seriesRule(series) },
    }))
  }
)

export const createClass = createServerFn({ method: "POST" })
  .validator((data: unknown) => classInput.parse(data))
  .handler(async ({ data }) => {
    const writer = await requireClassWriter()
    assertAssignsOwnCoach(writer, data.coachId)
    return createClassRecord(writer.clubId, data)
  })

export const createClassSeries = createServerFn({ method: "POST" })
  .validator((data: unknown) => classSeriesInput.parse(data))
  .handler(async ({ data }) => {
    const writer = await requireClassWriter()
    assertAssignsOwnCoach(writer, data.coachId)
    return createClassSeriesRecord(writer.clubId, data)
  })

export const updateClassSeries = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    classInput
      .extend({
        id: z.string().min(1),
        scope: z.enum(["following", "all"]),
        capacity: classInput.shape.capacity.unwrap(),
        rule: recurrenceRuleInput,
        confirmed: z.boolean(),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const writer = await requireClassWriter()
    assertAssignsOwnCoach(writer, data.coachId)
    await assertOwnsClasses(writer, data.id, data.scope)
    return updateClassSeriesRecord(writer.clubId, data)
  })

export const updateClass = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    classInput.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    const writer = await requireClassWriter()
    assertAssignsOwnCoach(writer, data.coachId)
    await assertOwnsClasses(writer, data.id, "this")
    return updateClassRecord(writer.clubId, data)
  })

export const deleteClass = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        scope: z.enum(["this", "following", "all"]).default("this"),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const writer = await requireClassWriter()
    await assertOwnsClasses(writer, data.id, data.scope)
    await deleteClassRecord(writer.clubId, data.id, data.scope)
    return { id: data.id }
  })

const attendeeInput = z.object({
  classId: z.string().min(1),
  customerId: z.string().min(1),
  // Also every later class of the class's series.
  following: z.boolean().default(false),
})

export const listClassAttendees = createServerFn({ method: "GET" })
  .validator((data: unknown) =>
    z.object({ classId: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) =>
    listAttendeeRecords(await currentClubId(), data.classId)
  )

// The classes signed up to, and the dates that were full.
export const addClassAttendee = createServerFn({ method: "POST" })
  .validator((data: unknown) => attendeeInput.parse(data))
  .handler(async ({ data }) => {
    const writer = await requireClassWriter()
    await assertOwnsClasses(
      writer,
      data.classId,
      data.following ? "following" : "this"
    )
    const { clubId } = writer
    if (data.following) {
      return addSeriesAttendeeRecord(clubId, data.classId, data.customerId)
    }
    await addAttendeeRecord(clubId, data.classId, data.customerId)
    return { classes: 1, full: [] as string[] }
  })

export const removeClassAttendee = createServerFn({ method: "POST" })
  .validator((data: unknown) => attendeeInput.parse(data))
  .handler(async ({ data }) => {
    const writer = await requireClassWriter()
    await assertOwnsClasses(
      writer,
      data.classId,
      data.following ? "following" : "this"
    )
    await (data.following ? removeSeriesAttendeeRecord : removeAttendeeRecord)(
      writer.clubId,
      data.classId,
      data.customerId
    )
  })
