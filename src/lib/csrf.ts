// Which requests the CSRF middleware (src/start.ts) checks. Organizations are
// sibling subdomains, so the same *site*: a page on one sends the other's
// SameSite=Lax session cookie with its requests. Every unsafe request that
// carries a cookie must come from the request's own origin, server function
// or not (Better Auth's /api/auth, the REST routes called with a session).
// Bearer-token callers send no cookie. The platform API never reads a session,
// and must answer 404, not 403, to stay hidden. The communications service's
// events don't either: a signature authorizes them.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])
const PLATFORM_API = "/api/platform/"
const COMMUNICATIONS_EVENTS = "/api/communications/events"

export function needsCsrfCheck(request: {
  handlerType: string
  method: string
  pathname: string
  hasCookie: boolean
}): boolean {
  if (request.handlerType === "serverFn") return true
  if (request.pathname.startsWith(PLATFORM_API)) return false
  if (request.pathname === COMMUNICATIONS_EVENTS) return false
  return !SAFE_METHODS.has(request.method.toUpperCase()) && request.hasCookie
}
