// Organizations, the tenant root (organizations.plan.md). Pure, so the host
// rules are unit-testable and usable anywhere.

// The organization migration 0026 created for the data that existed before
// organizations. Seeds and tests put their rows in it.
export const DEFAULT_ORGANIZATION_ID = "00000000-0000-0000-0000-00000000a001"
export const DEFAULT_ORGANIZATION_SLUG = "default"

// The statuses an organization or a club can have.
export const TENANT_STATUSES = ["active", "inactive"] as const

export type TenantStatus = (typeof TENANT_STATUSES)[number]

// A lowercase DNS label: the slug is the organization's subdomain.
export const ORGANIZATION_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function isValidOrganizationSlug(slug: string): boolean {
  return ORGANIZATION_SLUG.test(slug)
}

function hostname(host: string): string {
  return host.trim().toLowerCase().replace(/:\d*$/, "").replace(/\.+$/, "")
}

/**
 * The organization slug a request's Host header names: `kobra` for
 * `kobra.padel-admin.com` when the base domain is `padel-admin.com`. The port
 * is ignored. Null for the bare base domain, nested subdomains, other domains,
 * IP literals and anything that isn't a valid slug.
 */
export function organizationSlugFromHost(
  host: string,
  baseDomain: string
): string | null {
  if (host.trim().startsWith("[")) return null
  const name = hostname(host)
  const base = hostname(baseDomain)
  if (!base || !name.endsWith(`.${base}`)) return null
  const slug = name.slice(0, -(base.length + 1))
  return isValidOrganizationSlug(slug) ? slug : null
}
