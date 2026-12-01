import { AsyncLocalStorage } from "node:async_hooks"
import { sql } from "drizzle-orm"
import type { SQL } from "drizzle-orm"
import type { Pool, PoolClient } from "pg"

// Row-level security context (see drizzle/CLAUDE.md). Identity and
// organization-wide tables only show rows whose organization_id equals the
// `app.organization_id` setting, and club tables rows whose club_id equals
// `app.club_id`, unless `app.bypass_rls` is on. All are set per transaction
// (set_config(..., true)), never per session: the app reaches Postgres through
// PgBouncer in transaction mode, where a session setting would leak to other
// clients. With no scope, scoped tables look empty and writes to them fail, so
// a forgotten scope fails closed.

/**
 * A request's organization, and its club once known. The bypass is for
 * scripts and tests; its optional organization only fills in the
 * organization_id default on inserts.
 */
export type TenantScope =
  | { organizationId: string; clubId?: string }
  | { bypass: true; organizationId?: string }

interface ScopeHolder {
  scope?: TenantScope
}

const storage = new AsyncLocalStorage<ScopeHolder>()

// For scripts and tests that act on every club (seed, reset); see
// bypassRlsForProcess. Never set in the app server.
let processScope: TenantScope | undefined

export function currentScope(): TenantScope | undefined {
  return storage.getStore()?.scope ?? processScope
}

/** The organization the current request or scope is in, if any. */
export function currentOrganizationId(): string | undefined {
  return currentScope()?.organizationId
}

/**
 * Runs `fn` in the given organization, or with an empty scope when there's
 * none (the probes, metrics and platform API). `setRequestClub` adds the club
 * once it's known. Wraps every request (tenant-scope-middleware.ts).
 */
export function runRequest<T>(organizationId: string | null, fn: () => T): T {
  return storage.run(organizationId ? { scope: { organizationId } } : {}, fn)
}

/**
 * Scopes the rest of the current request to a club of its organization.
 * Called by resolveActiveClubId, the one place a request's club is decided,
 * with a club it read through the organization's scope. Outside a request it
 * does nothing; in a request without an organization it throws.
 */
export function setRequestClub(clubId: string): void {
  const holder = storage.getStore()
  if (!holder) return
  const scope = holder.scope
  if (!scope || "bypass" in scope)
    throw new Error("A club needs the request's organization first.")
  holder.scope = { organizationId: scope.organizationId, clubId }
}

// Set by @/db, which imports this module: the club's organization, read in
// the current scope (so another organization's club isn't found).
let findClubOrganization:
  | ((clubId: string) => Promise<string | null>)
  | undefined

export function registerClubOrganizationLookup(
  lookup: (clubId: string) => Promise<string | null>
): void {
  findClubOrganization = lookup
}

/**
 * Runs `fn` as the given club, whatever club the request is in: for work on a
 * club named explicitly (creating a club, the platform API), and for work that
 * outlives the request's async context (the AI tools, while streaming). The
 * club's organization is read in the current scope, so inside an
 * organization only its own clubs are found; any other club throws.
 */
export async function withClubScope<T>(
  clubId: string,
  fn: () => PromiseLike<T>
) {
  if (!findClubOrganization) throw new Error("@/db isn't loaded.")
  const organizationId = await findClubOrganization(clubId)
  if (!organizationId) throw new Error(`Club ${clubId} not found.`)
  return runScoped({ organizationId, clubId }, fn)
}

/** Runs `fn` in an organization, before or without a club. */
export function withOrganizationScope<T>(
  organizationId: string,
  fn: () => PromiseLike<T>
) {
  return runScoped({ organizationId }, fn)
}

/** Runs `fn` seeing every club's rows. Scripts and tests only. */
export function withRlsBypass<T>(fn: () => PromiseLike<T>) {
  return runScoped({ bypass: true }, fn)
}

// Awaits inside the scope: drizzle's query builders are lazy thenables, so
// `withClubScope(id, () => db.select()...)` would otherwise run the query when
// the caller awaits it, outside the scope.
function runScoped<T>(scope: TenantScope, fn: () => PromiseLike<T>) {
  return storage.run({ scope }, async () => await fn())
}

/**
 * Makes the whole process see every organization's and club's rows, with
 * inserts defaulting to `organizationId` when given. Scripts and tests only.
 */
export function bypassRlsForProcess(organizationId?: string): void {
  processScope = { bypass: true, organizationId }
}

// The settings a scope applies, as [name, value] pairs.
function scopeSettings(scope: TenantScope): [string, string][] {
  const settings: [string, string][] = []
  if ("bypass" in scope) settings.push(["app.bypass_rls", "on"])
  if (scope.organizationId)
    settings.push(["app.organization_id", scope.organizationId])
  if ("clubId" in scope && scope.clubId)
    settings.push(["app.club_id", scope.clubId])
  return settings
}

/** The statement that applies `scope` to the current transaction. */
export function scopeStatement(scope: TenantScope): SQL {
  const calls = scopeSettings(scope).map(
    ([name, value]) => sql`set_config(${name}, ${value}, true)`
  )
  return sql`select ${sql.join(calls, sql`, `)}`
}

// The same, inlined, so it can share one round trip with BEGIN (a
// multi-statement query can't take parameters).
function inlineScopeStatement(client: PoolClient, scope: TenantScope): string {
  const calls = scopeSettings(scope).map(
    ([name, value]) =>
      `set_config('${name}', ${client.escapeLiteral(value)}, true)`
  )
  return `SELECT ${calls.join(", ")}`
}

type QueryFn = (...args: unknown[]) => Promise<unknown>

async function scopedQuery(pool: Pool, scope: TenantScope, args: unknown[]) {
  const client = await pool.connect()
  try {
    await client.query(`BEGIN; ${inlineScopeStatement(client, scope)}`)
    const result = await (client.query as QueryFn)(...args)
    await client.query("COMMIT")
    client.release()
    return result
  } catch (error) {
    await client.query("ROLLBACK").then(
      () => client.release(),
      (rollbackError: Error) => client.release(rollbackError)
    )
    throw error
  }
}

/**
 * Makes `pool.query` (what drizzle uses outside a transaction) run each query
 * in its own transaction with the current scope applied. Queries with no scope,
 * or in the callback style, go through unchanged.
 */
export function scopePoolQueries(pool: Pool): void {
  const query = pool.query.bind(pool) as QueryFn
  pool.query = ((...args: unknown[]) => {
    const scope = currentScope()
    if (!scope || typeof args.at(-1) === "function") return query(...args)
    return scopedQuery(pool, scope, args)
  }) as typeof pool.query
}
