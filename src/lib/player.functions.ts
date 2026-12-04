import { createServerFn } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { APIError } from "better-auth/api"
import { asc, eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { club } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { auth } from "@/lib/auth"
import { requirePlayer } from "@/lib/auth.server"
import { getAppSettingsRecord } from "@/lib/app-settings.server"
import { DEFAULT_APP_SETTINGS, passwordPolicyError } from "@/lib/app-settings"
import { birthDateInput } from "@/lib/birth-date"
import { AppError } from "@/lib/errors"
import { hasPhoneDigits } from "@/lib/person-keys"
import {
  getPlayerProfile as readPlayerProfile,
  listPlayerSchedule,
  updatePlayerProfile as savePlayerProfile,
} from "@/lib/player-portal.server"

// A Player's own pages. Every function acts on the signed-in Player's customer
// (requirePlayer), so none takes an id.

export const getPlayerSchedule = createServerFn({ method: "GET" }).handler(
  async () => listPlayerSchedule((await requirePlayer()).customerId)
)

export const getPlayerProfile = createServerFn({ method: "GET" }).handler(
  async () => readPlayerProfile((await requirePlayer()).customerId)
)

const profileInput = z.object({
  email: z.string().email(),
  phone: z.string().min(1).refine(hasPhoneDigits),
  birthDate: birthDateInput,
})

export const updatePlayerProfile = createServerFn({ method: "POST" })
  .validator((data: unknown) => profileInput.parse(data))
  .handler(async ({ data }) => {
    const { session, customerId } = await requirePlayer()
    await savePlayerProfile(session.user.id, customerId, {
      ...data,
      birthDate: data.birthDate ?? null,
    })
  })

// A Player belongs to no club, so their password follows the policy of the
// organization's first club (the one Owners and Admins land in).
async function organizationPasswordPolicy() {
  const rows = await db
    .select({ id: club.id })
    .from(club)
    .where(eq(club.status, "active"))
    .orderBy(asc(club.createdAt), asc(club.id))
    .limit(1)
  const clubId = rows.at(0)?.id
  if (!clubId) return DEFAULT_APP_SETTINGS.security
  return withClubScope(
    clubId,
    async () => (await getAppSettingsRecord(clubId)).security
  )
}

export const changePlayerPassword = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(1),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    await requirePlayer()
    const policyError = passwordPolicyError(
      await organizationPasswordPolicy(),
      data.newPassword
    )
    if (policyError) throw new AppError("errors.user.weakPassword", policyError)
    try {
      await auth.api.changePassword({
        body: {
          currentPassword: data.currentPassword,
          newPassword: data.newPassword,
        },
        headers: getRequest().headers,
      })
    } catch (error) {
      if (error instanceof APIError && error.body?.code === "INVALID_PASSWORD")
        throw new AppError(
          "errors.player.wrongPassword",
          "La contraseña actual no es correcta."
        )
      throw error
    }
  })

/** The policy a Player's new password must meet, to check it in the form. */
export const getPlayerPasswordPolicy = createServerFn({
  method: "GET",
}).handler(async () => {
  await requirePlayer()
  return organizationPasswordPolicy()
})
