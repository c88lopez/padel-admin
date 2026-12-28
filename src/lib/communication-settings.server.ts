import { eq } from "drizzle-orm"
import { db } from "@/db"
import { withClubScope } from "@/db/tenant"
import { clubCommunications, organizationCommunications } from "@/db/schema"
import { DEFAULT_ORGANIZATION_COMMUNICATIONS } from "@/lib/communications"
import type { OrganizationCommunications } from "@/lib/communications"
import { organizationScope } from "@/lib/organization-scope.server"

// Data access for the organization's communications settings (defaults until
// their first save) and each club's FAQ. Wrapped by
// communications.functions.ts, which, like the templates' and groups'
// functions, guards with requireCommunications (communications-access.server).

export async function getOrganizationCommunicationsRecord(): Promise<OrganizationCommunications> {
  const rows = await db
    .select({
      enabled: organizationCommunications.enabled,
      faq: organizationCommunications.faq,
      defaultCountry: organizationCommunications.defaultCountry,
      botEnabled: organizationCommunications.botEnabled,
      botDailyLimit: organizationCommunications.botDailyLimit,
      botCanBook: organizationCommunications.botCanBook,
      remindersEnabled: organizationCommunications.remindersEnabled,
      reminderHoursBefore: organizationCommunications.reminderHoursBefore,
    })
    .from(organizationCommunications)
    .where(eq(organizationCommunications.organizationId, organizationScope()))
    .limit(1)
  return rows.at(0) ?? DEFAULT_ORGANIZATION_COMMUNICATIONS
}

// Writes only the patched fields, so two settings saved at once from the same
// page don't undo each other.
export async function updateOrganizationCommunicationsRecord(
  patch: Partial<OrganizationCommunications>
): Promise<OrganizationCommunications> {
  await db
    .insert(organizationCommunications)
    .values({
      ...DEFAULT_ORGANIZATION_COMMUNICATIONS,
      ...patch,
      organizationId: organizationScope(),
    })
    .onConflictDoUpdate({
      target: organizationCommunications.organizationId,
      set: { ...patch, updatedAt: new Date() },
    })
  return getOrganizationCommunicationsRecord()
}

/** What the assistant knows about one club, in any of the organization's. */
export async function getClubFaqRecord(clubId: string): Promise<string> {
  const rows = await withClubScope(clubId, () =>
    db
      .select({ faq: clubCommunications.faq })
      .from(clubCommunications)
      .where(eq(clubCommunications.clubId, clubId))
  )
  return rows.at(0)?.faq ?? ""
}

export async function updateClubFaqRecord(
  clubId: string,
  faq: string
): Promise<void> {
  await withClubScope(clubId, () =>
    db
      .insert(clubCommunications)
      .values({ clubId, faq })
      .onConflictDoUpdate({
        target: clubCommunications.clubId,
        set: { faq, updatedAt: new Date() },
      })
  )
}
