import { requirePermission } from "@/lib/auth.server"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { AppError } from "@/lib/errors"

// Apart from the settings' data access, which the reminder job also uses:
// auth.server needs a request, and can't be bundled outside the app.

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
