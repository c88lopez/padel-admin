import { createFileRoute } from "@tanstack/react-router"
import { withOrganizationScope } from "@/db/tenant"
import { apiErrorResponse } from "@/lib/api-auth"
import {
  handleServiceEvent,
  serviceEvent,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyEventSignature,
} from "@/lib/communications-events.server"
import { logger } from "@/lib/logger.server"
import { getOrganizationRecord } from "@/lib/organizations.server"

// POST /api/communications/events: the communications service's events
// (src/lib/communications-events.server.ts), signed with
// COMMUNICATIONS_EVENTS_SECRET. Runs without an organization, like the
// platform API: the event's tenantId is the organization, entered here. A
// non-2xx answer makes the service deliver the event again later.
export const Route = createFileRoute("/api/communications/events")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        try {
          const secret = process.env.COMMUNICATIONS_EVENTS_SECRET
          if (!secret)
            return Response.json(
              { error: "Events aren't configured." },
              { status: 503 }
            )
          const body = await request.text()
          if (
            !verifyEventSignature(
              secret,
              body,
              request.headers.get(TIMESTAMP_HEADER),
              request.headers.get(SIGNATURE_HEADER)
            )
          )
            return Response.json({ error: "Bad signature." }, { status: 401 })

          let json: unknown
          try {
            json = JSON.parse(body)
          } catch {
            return Response.json({ error: "Invalid JSON." }, { status: 400 })
          }
          const event = serviceEvent.parse(json)
          const organization = await getOrganizationRecord(event.tenantId)
          // Nothing to do for an organization that's gone: retrying won't
          // change that.
          if (!organization) {
            logger.warn(
              { eventId: event.id },
              "communications event for an unknown organization"
            )
            return new Response(null, { status: 204 })
          }
          await withOrganizationScope(organization.id, () =>
            handleServiceEvent(event)
          )
          return new Response(null, { status: 204 })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
