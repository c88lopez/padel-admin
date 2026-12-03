import { currentOrganizationId } from "@/db/tenant"
import { AppError } from "@/lib/errors"

/**
 * The organization the current request or scope is in, for data shared by its
 * clubs (coaches, customers). Throws outside one. Unlike
 * auth.server's requireOrganizationId it needs no request, so scripts (the
 * seed) can use it under bypassRlsForProcess(organizationId).
 */
export function organizationScope(): string {
  const id = currentOrganizationId()
  if (!id)
    throw new AppError(
      "errors.organization.notFound",
      "No se encontró la organización."
    )
  return id
}
