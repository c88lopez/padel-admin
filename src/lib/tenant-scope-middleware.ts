import { createMiddleware } from "@tanstack/react-start"
import { parseAppBaseUrl } from "@/lib/app-url"
import { organizationSlugFromHost } from "@/lib/organizations"

// Paths that answer without an organization: the probes, the local metrics
// route, the communications service's events (which name theirs in the body)
// and the platform API (which names its organization in the path).
const ORGANIZATION_FREE = [
  "/api/healthz",
  "/api/readyz",
  "/api/metrics",
  "/api/communications/events",
]
const ORGANIZATION_FREE_PREFIX = "/api/platform/"

export function needsOrganization(pathname: string): boolean {
  return (
    !ORGANIZATION_FREE.includes(pathname) &&
    !pathname.startsWith(ORGANIZATION_FREE_PREFIX)
  )
}

// Global request middleware that picks the request's organization from its
// host (`<slug>.<APP_BASE_URL host>`) and gives the request its own row-level
// security scope in it (src/db/tenant.ts), so everything after it, Better Auth
// included, only sees that organization's rows. An unknown or inactive
// organization, the bare base domain and other hosts get a plain 404.
// resolveActiveClubId adds the club later. Imported dynamically inside
// `.server()`, like the other global middlewares, so `node:async_hooks` and the
// database never reach the client bundle.
export const tenantScopeMiddleware = createMiddleware({
  type: "request",
}).server(async ({ request, next }) => {
  const { runRequest } = await import("@/db/tenant")
  if (!needsOrganization(new URL(request.url).pathname)) {
    return runRequest(null, () => next())
  }
  const slug = organizationSlugFromHost(
    request.headers.get("host") ?? "",
    parseAppBaseUrl(process.env.APP_BASE_URL).baseDomain
  )
  const { findActiveOrganizationBySlug } =
    await import("@/lib/organizations.server")
  const organization = slug ? await findActiveOrganizationBySlug(slug) : null
  if (!organization) return new Response("Not Found", { status: 404 })
  return runRequest(organization.id, () => next())
})
