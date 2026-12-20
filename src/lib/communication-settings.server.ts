import { eq } from "drizzle-orm"
import { db } from "@/db"
import { clubCommunications, organizationCommunications } from "@/db/schema"
import {
  DEFAULT_CLUB_COMMUNICATIONS,
  DEFAULT_ORGANIZATION_COMMUNICATIONS,
} from "@/lib/communications"
import type {
  ClubCommunications,
  OrganizationCommunications,
} from "@/lib/communications"
import { AppError } from "@/lib/errors"
import { requirePermission } from "@/lib/auth.server"
import { organizationScope } from "@/lib/organization-scope.server"

// Data access for the communications switches and settings: the
// organization's row and each club's, both defaults until their first save.
// Wrapped by communications.functions.ts, which, like the templates' and
// groups' functions, guards with requireCommunications.

export async function getOrganizationCommunicationsRecord(): Promise<OrganizationCommunications> {
  const rows = await db
    .select({
      enabled: organizationCommunications.enabled,
      faq: organizationCommunications.faq,
      defaultCountry: organizationCommunications.defaultCountry,
    })
    .from(organizationCommunications)
    .where(eq(organizationCommunications.organizationId, organizationScope()))
    .limit(1)
  return rows.at(0) ?? DEFAULT_ORGANIZATION_COMMUNICATIONS
}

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

/**
 * Guards the Comunicaciones section's server functions: the permission, and
 * the module on for the organization.
 */
export async function requireCommunications() {
  const session = await requirePermission("communications:manage")
  if (!(await getOrganizationCommunicationsRecord()).enabled)
    throw new AppError(
      "errors.communications.disabled",
      "Las comunicaciones están desactivadas para la organización."
    )
  return session
}

export async function getClubCommunicationsRecord(
  clubId: string
): Promise<ClubCommunications> {
  const rows = await db
    .select({
      enabled: clubCommunications.enabled,
      senderMode: clubCommunications.senderMode,
      botEnabled: clubCommunications.botEnabled,
      faq: clubCommunications.faq,
      remindersEnabled: clubCommunications.remindersEnabled,
      reminderHoursBefore: clubCommunications.reminderHoursBefore,
      botDailyLimit: clubCommunications.botDailyLimit,
    })
    .from(clubCommunications)
    .where(eq(clubCommunications.clubId, clubId))
    .limit(1)
  return rows.at(0) ?? DEFAULT_CLUB_COMMUNICATIONS
}

/** A club's settings, refusing to send when its communications are off. */
export async function requireClubCommunicationsOn(
  clubId: string
): Promise<ClubCommunications> {
  const settings = await getClubCommunicationsRecord(clubId)
  if (!settings.enabled)
    throw new AppError(
      "errors.communications.clubDisabled",
      "Las comunicaciones del club están desactivadas: actívalas en Ajustes."
    )
  return settings
}

// Writes only the patched fields, so two settings saved at once from the same
// page don't undo each other.
export async function updateClubCommunicationsRecord(
  clubId: string,
  patch: Partial<ClubCommunications>
): Promise<ClubCommunications> {
  await db
    .insert(clubCommunications)
    .values({ ...DEFAULT_CLUB_COMMUNICATIONS, ...patch, clubId })
    .onConflictDoUpdate({
      target: clubCommunications.clubId,
      set: { ...patch, updatedAt: new Date() },
    })
  return getClubCommunicationsRecord(clubId)
}
