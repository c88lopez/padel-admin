import { createServerFn } from "@tanstack/react-start"
import { eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { club, user } from "@/db/schema"
import { requireClubId, requireSession } from "@/lib/auth.server"
import { ACCENT_COLORS, FONT_SIZE_KEYS, THEME_MODES } from "@/lib/ui-settings"

const preferencesInput = z
  .object({
    theme: z.enum(THEME_MODES),
    fontSize: z.enum(FONT_SIZE_KEYS),
  })
  .partial()

const accentInput = z.object({
  accent: z.string().refine((key) => ACCENT_COLORS.some((a) => a.key === key)),
})

// Theme and font size are the caller's own, so any signed-in user sets them.
export const updateUiPreferences = createServerFn({ method: "POST" })
  .validator((data: unknown) => preferencesInput.parse(data))
  .handler(async ({ data }) => {
    const session = await requireSession()
    await db
      .update(user)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(user.id, session.user.id))
  })

// The accent is the active club's branding, seen by all of its users.
export const updateClubAccent = createServerFn({ method: "POST" })
  .validator((data: unknown) => accentInput.parse(data))
  .handler(async ({ data }) => {
    const clubId = await requireClubId("settings:manage")
    await db
      .update(club)
      .set({ accent: data.accent })
      .where(eq(club.id, clubId))
  })
