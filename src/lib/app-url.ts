// Where browsers reach the app: APP_BASE_URL, the address without an
// organization (`http://localhost:3003`, `http://homelab.home.arpa:30084`,
// `https://padel-admin.com`). Each organization is a subdomain of it
// (`<slug>.<host>`, same protocol and port). Pure, so it's unit-testable.

export const DEFAULT_APP_BASE_URL = "http://localhost:3003"

export interface AppUrl {
  protocol: "http" | "https"
  // The host name the organization subdomains hang off, without the port.
  baseDomain: string
  // Empty for the protocol's default port.
  port: string
}

export function parseAppBaseUrl(value: string | undefined): AppUrl {
  const url = new URL(value || DEFAULT_APP_BASE_URL)
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error(`APP_BASE_URL must be http or https: ${value}`)
  return {
    protocol: url.protocol === "https:" ? "https" : "http",
    baseDomain: url.hostname,
    port: url.port,
  }
}

/** The host pattern every organization's host matches, for Better Auth. */
export function organizationHostPattern({ baseDomain, port }: AppUrl): string {
  return `*.${baseDomain}${port ? `:${port}` : ""}`
}

/** An organization's own origin, e.g. `http://default.localhost:3003`. */
export function organizationOrigin(app: AppUrl, slug: string): string {
  return `${app.protocol}://${slug}.${app.baseDomain}${app.port ? `:${app.port}` : ""}`
}
