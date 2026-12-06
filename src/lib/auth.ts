import { betterAuth } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import * as schema from "@/db/schema"
import { organizationHostPattern, parseAppBaseUrl } from "@/lib/app-url"

const ARCHIVED_MESSAGE =
  "Esta cuenta está archivada. Contacta con un administrador."

async function isArchived(where: ReturnType<typeof eq>): Promise<boolean> {
  const rows = await db
    .select({ status: schema.user.status })
    .from(schema.user)
    .where(where)
    .limit(1)
  return rows.length > 0 && rows[0].status === "archived"
}

const appUrl = parseAppBaseUrl(process.env.APP_BASE_URL)

// Server-side Better Auth instance. Reads BETTER_AUTH_SECRET from the
// environment. Sessions/accounts/users live in our Postgres via Drizzle, in
// the request's organization (tenant-scope-middleware.ts).
//
// Each organization has its own host, so the base URL comes from the request,
// among the organization hosts of APP_BASE_URL. Cookies stay host-only (no
// crossSubDomainCookies). Better Auth trusts every allowed host as an origin,
// so another organization's pages pass its own CSRF check: the app's
// csrfMiddleware (src/start.ts) checks for the exact origin instead.
export const auth = betterAuth({
  baseURL: {
    allowedHosts: [organizationHostPattern(appUrl)],
    protocol: appUrl.protocol,
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  emailAndPassword: {
    enabled: true,
  },
  user: {
    additionalFields: {
      // Managed server-side via users.functions.ts, never from client input.
      role: { type: "string", required: false, input: false },
      status: { type: "string", required: false, input: false },
      // A Coach's coach (users.functions.ts), which limits it to that coach's
      // classes (class-access.server.ts).
      coachId: { type: "string", required: false, input: false },
      // UI preferences, changed through ui-preferences.functions.ts.
      theme: { type: "string", required: false, input: false },
      fontSize: { type: "string", required: false, input: false },
    },
  },
  hooks: {
    // Reject archived accounts at sign-in with a clear message (runs before
    // credential verification, so it isn't masked as "invalid password").
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email") return
      const email = ctx.body?.email as string | undefined
      if (email && (await isArchived(eq(schema.user.email, email)))) {
        throw new APIError("FORBIDDEN", { message: ARCHIVED_MESSAGE })
      }
    }),
  },
  databaseHooks: {
    session: {
      create: {
        // Defense in depth: block session creation for archived accounts via
        // any other path too.
        before: async (session) => {
          if (await isArchived(eq(schema.user.id, session.userId))) {
            throw new APIError("FORBIDDEN", { message: ARCHIVED_MESSAGE })
          }
          return { data: session }
        },
      },
    },
  },
  // tanstackStartCookies must be the last plugin so it can wrap cookie handling.
  plugins: [tanstackStartCookies()],
})
