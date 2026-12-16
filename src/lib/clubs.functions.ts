import { createServerFn } from "@tanstack/react-start"
import { setCookie } from "@tanstack/react-start/server"
import { asc, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { club } from "@/db/schema"
import {
  ACTIVE_CLUB_COOKIE,
  requirePermission,
  requireSession,
  resolveActiveClubId,
} from "@/lib/auth.server"
import {
  listAccessibleClubIds,
  listAccessibleClubs,
} from "@/lib/club-members.server"
import { AppError } from "@/lib/errors"
import { listActivityRecords } from "@/lib/activities.server"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import type { ActivitySummary } from "@/lib/activities/templates"

// Clubs are created, renamed and deleted only through the hidden platform API
// (src/routes/api/platform/organizations). These functions cover what a club's own
// users do: pick which of their clubs to act in, and rename the active one.

// Clubs available for assignment in the user drawer: every active club of the
// organization. Only Owner and Admin manage users, and they reach all of them.
export const listClubOptions = createServerFn({ method: "GET" }).handler(
  async () => {
    await requirePermission("users:manage")
    return db
      .select({ id: club.id, name: club.name })
      .from(club)
      .where(eq(club.status, "active"))
      .orderBy(asc(club.name))
  }
)

// Renames the caller's currently active club, so a club's own Owner/Admin can
// edit their club profile from Settings → General. Scoped to the active club so
// it can't touch other clubs.
export const renameActiveClub = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ name: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    const session = await requirePermission("settings:manage")
    const clubId = await resolveActiveClubId(session.user)
    if (!clubId)
      throw new AppError(
        "errors.club.noActiveToRename",
        "No hay un club activo para renombrar."
      )
    const name = data.name.trim()
    if (!name)
      throw new AppError(
        "errors.club.nameRequired",
        "El nombre del club es obligatorio."
      )
    await db.update(club).set({ name }).where(eq(club.id, clubId))
    return { id: clubId, name }
  })

export interface ClubContext {
  activeClubId: string | null
  activeClubName: string | null
  // `accent` is each club's branding color (an ACCENT_COLORS key).
  clubs: { id: string; name: string; accent: string }[]
  // The active club's activities; drives which sections the navigation shows.
  activities: ActivitySummary[]
  // The organization has WhatsApp communications on.
  communicationsEnabled: boolean
}

// Club context for the sidebar club switcher: the clubs the user reaches
// (every active club for Owner and Admin, the assigned ones otherwise). The
// active club is always one of them.
export const getClubContext = createServerFn({ method: "GET" }).handler(
  async (): Promise<ClubContext> => {
    const session = await requireSession()
    const activeClubId = await resolveActiveClubId(session.user)
    const clubs = (await listAccessibleClubs(session.user)).sort((a, b) =>
      a.name.localeCompare(b.name)
    )
    const activeClubName =
      clubs.find((c) => c.id === activeClubId)?.name ?? null
    const activities = activeClubId
      ? (await listActivityRecords(activeClubId)).map(
          ({ id, templateKey, name, active }) => ({
            id,
            templateKey,
            name,
            active,
          })
        )
      : []
    const { enabled: communicationsEnabled } =
      await getOrganizationCommunicationsRecord()
    return {
      activeClubId,
      activeClubName,
      clubs,
      activities,
      communicationsEnabled,
    }
  }
)

// Selects which club to act as, among the clubs the user reaches. Persists in
// an http-only cookie.
export const setActiveClub = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ clubId: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    const session = await requireSession()
    if (!(await listAccessibleClubIds(session.user)).includes(data.clubId)) {
      throw new AppError("errors.club.noAccess", "No tienes acceso a ese club.")
    }

    setCookie(ACTIVE_CLUB_COOKIE, data.clubId, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
    })
    return { clubId: data.clubId }
  })
