import { getRouteApi } from "@tanstack/react-router"

const authenticatedRoute = getRouteApi("/_authenticated")

/** True when the organization uses WhatsApp communications. */
export function useCommunicationsEnabled(): boolean {
  return authenticatedRoute.useLoaderData().clubContext.communicationsEnabled
}
