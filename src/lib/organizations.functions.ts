import { createServerFn } from "@tanstack/react-start"
import { eq } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { organization } from "@/db/schema"
import { requireOrganizationId, requirePermission } from "@/lib/auth.server"

// The organization's name, for the login page: public, since the host already
// names the organization.
export const getOrganizationName = createServerFn({ method: "GET" }).handler(
  async () => {
    const rows = await db
      .select({ name: organization.name })
      .from(organization)
      .where(eq(organization.id, requireOrganizationId()))
      .limit(1)
    return rows.at(0)?.name ?? ""
  }
)

// Renames the request's organization (Settings → Organización). The slug isn't
// editable here: it's the organization's host, so it changes only through the
// platform API.
export const renameOrganization = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ name: z.string().trim().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    await requirePermission("users:manage")
    await db
      .update(organization)
      .set({ name: data.name })
      .where(eq(organization.id, requireOrganizationId()))
    return { name: data.name }
  })
