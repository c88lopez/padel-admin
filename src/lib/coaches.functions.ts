import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import {
  coachNotLinked,
  currentClubId,
  requireClubId,
  requireSession,
} from "@/lib/auth.server"
import {
  coachClassesByClub,
  createCoachRecord,
  deleteCoachRecord,
  listCoachRecords,
  updateCoachRecord,
} from "@/lib/coaches.server"
import { birthDateInput } from "@/lib/birth-date"
import { hasPhoneDigits } from "@/lib/person-keys"

const coachInput = z.object({
  name: z.string().min(1),
  phone: z.string().min(1).refine(hasPhoneDigits),
  birthDate: birthDateInput,
  // See CoachInput (coaches.server.ts).
  templateKeys: z.array(z.string().min(1)).max(20).optional(),
})

const coachId = z.object({ id: z.string().min(1) })

export type { CoachListRecord, CoachRecord } from "@/lib/coaches.server"

// Coaches are the organization's; the club only scopes who may read them.
export const listCoaches = createServerFn({ method: "GET" }).handler(
  async () => {
    await currentClubId()
    return listCoachRecords()
  }
)

export const createCoach = createServerFn({ method: "POST" })
  .validator((data: unknown) => coachInput.parse(data))
  .handler(async ({ data }) =>
    createCoachRecord(await requireClubId("coaches:manage"), data)
  )

export const updateCoach = createServerFn({ method: "POST" })
  .validator((data: unknown) => coachInput.extend(coachId.shape).parse(data))
  .handler(async ({ data }) =>
    updateCoachRecord(await requireClubId("coaches:manage"), data)
  )

// A Coach editing its own coach (user.coach_id): its details, never the
// activities it teaches, and never another coach.
export const updateOwnCoach = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    coachInput.omit({ templateKeys: true }).parse(data)
  )
  .handler(async ({ data }) => {
    const clubId = await requireClubId("ownCoach:manage")
    const { user } = await requireSession()
    if (!user.coachId) throw coachNotLinked()
    return updateCoachRecord(clubId, { ...data, id: user.coachId })
  })

// The classes, per club, that deleting the coach leaves without one.
export const coachDeleteImpact = createServerFn({ method: "GET" })
  .validator((data: unknown) => coachId.parse(data))
  .handler(async ({ data }) => {
    await requireClubId("coaches:manage")
    return coachClassesByClub(data.id)
  })

export const deleteCoach = createServerFn({ method: "POST" })
  .validator((data: unknown) => coachId.parse(data))
  .handler(async ({ data }) => {
    await requireClubId("coaches:manage")
    await deleteCoachRecord(data.id)
    return { id: data.id }
  })
