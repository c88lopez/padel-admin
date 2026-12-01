# Auth, permissions & scoping

- Roles and the permission matrix live in `src/lib/permissions.ts` (`can(role, permission)`), shared by server enforcement and client UI gating. No role bypasses it. Every user belongs to one organization (the tenant root, picked by the request's host). Owner and Admin reach every active club of it; the other roles reach the clubs they're assigned to (`club_member`), at least one (`reachesEveryClub`, `listAccessibleClubs` in `club-members.server.ts`).
- Server functions enforce access via `auth.server.ts`: `requireSession`, `requirePermission`, `currentClubId` (scoping reads), `requireClubId(permission)` (scoping + authorizing writes).
- Almost all data is **club-scoped**. Every query filters by the active club id; never trust a client-supplied club id. Users who reach several clubs switch between them via the `active_club_id` cookie (host-only, so one per organization), which only ever selects one of the clubs they reach. Only Owners and Admins manage users, and they assign any club of the organization (`users.functions.ts`).
- Postgres row-level security backs that up: every club table has `club_id` and a `club_isolation` policy, and `resolveActiveClubId` scopes the request to its club (`src/db/tenant.ts`). Work on a club named explicitly (not the active one) goes in `withClubScope(clubId, fn)`. Details and migration rules: `drizzle/CLAUDE.md`.
- Route guards (`route-guards.ts` `ensurePermission`) are UX-only redirects; server functions are the real authority.
- REST routes under `src/routes/api/*` use `api-auth.ts` (`requireApiAccess`): accepts either a `Bearer ADMIN_API_KEY` token or a permitted session, plus `apiErrorResponse` for consistent JSON errors. Use constant-time comparison for secrets; never log or expose them.

- The hidden **platform API** (`src/routes/api/platform/*`) is for the app's owners only: organization and club provisioning (`/api/platform/organizations`, with clubs under `…/:organizationId/clubs`) and activities. It runs on any host, without an organization, and each handler enters the organization it names with `inOrganization` (`organizations.server.ts`). It uses `requirePlatformKey` (`api-auth.ts`): only a `Bearer PLATFORM_API_KEY` token, never a session, and it answers 404 on a missing/wrong key (or when the key is unset) so the endpoints stay hidden. Don't link it from the UI.

# Error handling

- Server functions throw `AppError(code, message, params?)` from `src/lib/errors.ts`: a stable `code` for logic, the Spanish `message` to show, and optional `params` the client acts on. All three are serialized across the server→client boundary; show the message with `errorMessage(err, fallback?)` and read code/params with `appErrorPayload`.
- REST API routes keep their own English JSON contract via `ApiError` — do not mix the two models.
