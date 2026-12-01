import { createFileRoute } from "@tanstack/react-router"
import {
  clubInput,
  createClubRecord,
  listClubRecords,
} from "@/lib/clubs.server"
import { inOrganization } from "@/lib/organizations.server"
import {
  apiErrorResponse,
  readJsonBody,
  requirePlatformKey,
} from "@/lib/api-auth"

type Ctx = { request: Request; params: { organizationId: string } }

// Hidden platform API (app owners only, PLATFORM_API_KEY):
//   GET  /api/platform/organizations/:organizationId/clubs — the organization's
//        clubs
//   POST /api/platform/organizations/:organizationId/clubs — create a club with
//        its default activity, spaces and reservation settings
export const Route = createFileRoute(
  "/api/platform/organizations/$organizationId/clubs/"
)({
  server: {
    handlers: {
      GET: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          return Response.json(
            await inOrganization(params.organizationId, () => listClubRecords())
          )
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      POST: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const data = clubInput.parse(await readJsonBody(request))
          const created = await inOrganization(params.organizationId, () =>
            createClubRecord(data)
          )
          return Response.json(created, { status: 201 })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
