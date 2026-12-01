import { createCsrfMiddleware, createStart } from "@tanstack/react-start"
import { needsCsrfCheck } from "@/lib/csrf"
import { metricsRequestMiddleware } from "@/lib/metrics-middleware"
import { requestLogMiddleware } from "@/lib/request-log-middleware"
import { tenantScopeMiddleware } from "@/lib/tenant-scope-middleware"

// Rejects cross-origin calls (403) by checking Sec-Fetch-Site, then Origin,
// then Referer against the request's own origin: every server function, and
// every unsafe request that carries a cookie (src/lib/csrf.ts). Another
// organization's subdomain is cross-origin, though it's the same site.
const csrfMiddleware = createCsrfMiddleware({
  filter: ({ handlerType, request }) =>
    needsCsrfCheck({
      handlerType,
      method: request.method,
      pathname: new URL(request.url).pathname,
      hasCookie: request.headers.has("cookie"),
    }),
})

// Global Start instance. Registers the Prometheus and request-log middlewares,
// so every request the server handles (page renders + server functions) is
// timed, counted and logged. Their `.server()` bodies are the only places that
// pull in `prom-client` and pino, keeping them out of the client bundle. CSRF
// runs after them so rejected requests are still counted and logged. The
// tenant scope (row-level security) wraps everything that can reach the
// database.
export const startInstance = createStart(() => ({
  requestMiddleware: [
    metricsRequestMiddleware,
    requestLogMiddleware,
    csrfMiddleware,
    tenantScopeMiddleware,
  ],
}))
