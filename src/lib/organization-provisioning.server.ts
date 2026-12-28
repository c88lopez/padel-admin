import { eq } from "drizzle-orm"
import { db } from "@/db"
import { organization } from "@/db/schema"
import { withOrganizationScope } from "@/db/tenant"
import { assertSlugFree, recordColumns } from "@/lib/organizations.server"
import type {
  OrganizationInput,
  OrganizationRecord,
} from "@/lib/organizations.server"
import { createUserRecord } from "@/lib/users.server"
import type { UserRecord } from "@/lib/users.server"

// Apart from organizations.server, which the reminder job also uses: creating
// the Owner needs Better Auth, which can't be bundled outside the app.

/**
 * Creates an organization and its first Owner. With no clubs yet, the Owner
 * reaches none until the first club is created (POST …/clubs).
 */
export async function createOrganizationRecord(
  data: OrganizationInput
): Promise<{ organization: OrganizationRecord; owner: UserRecord }> {
  await assertSlugFree(data.slug)
  const [created] = await db
    .insert(organization)
    .values({ slug: data.slug, name: data.name })
    .returning(recordColumns)
  try {
    const owner = await withOrganizationScope(created.id, () =>
      createUserRecord({ ...data.owner, role: "Owner" })
    )
    return { organization: created, owner }
  } catch (error) {
    // No organization without a way in.
    await db.delete(organization).where(eq(organization.id, created.id))
    throw error
  }
}
