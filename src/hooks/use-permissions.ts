import { useRouteContext } from "@tanstack/react-router"
import { can, classAccess, managesClassOf } from "@/lib/permissions"
import type { Permission } from "@/lib/permissions"

/**
 * Client-side permission check for the current user's role. Reads the user from
 * the authenticated route context (resolved server-side in `beforeLoad`), so it
 * is available synchronously with no session-fetch flash.
 */
export function useCan(permission: Permission): boolean {
  const { user } = useRouteContext({ from: "/_authenticated" })
  return can(user.role, permission)
}

/** The current user's coach (a Coach's login), if linked. */
export function useOwnCoachId(): string | null {
  const { user } = useRouteContext({ from: "/_authenticated" })
  return user.coachId ?? null
}

/**
 * Which classes the current user manages (UI gating; the server checks the
 * same through class-access.server.ts). A Coach manages only its own coach's
 * and, unlinked, none.
 */
export function useClassAccess() {
  const { user } = useRouteContext({ from: "/_authenticated" })
  const access = classAccess(user.role)
  const ownCoachId = access === "own" ? (user.coachId ?? null) : null
  return {
    // Whether the user can create classes at all.
    canCreate: access === "all" || ownCoachId !== null,
    // The only coach the user can give a class to; null for any.
    ownCoachId,
    manages: (classCoachId: string | null) =>
      managesClassOf(access, ownCoachId, classCoachId),
  }
}
