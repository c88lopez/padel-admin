import { createFileRoute } from "@tanstack/react-router"
import {
  clubPatchInput,
  deleteClubRecord,
  getClubRecord,
  updateClubRecord,
} from "@/lib/clubs.server"
import { inOrganization } from "@/lib/organizations.server"
import {
  apiErrorResponse,
  readJsonBody,
  requirePlatformKey,
} from "@/lib/api-auth"
import { ApiError } from "@/lib/api-error"

type Ctx = {
  request: Request
  params: { organizationId: string; clubId: string }
}

// Hidden platform API (app owners only, PLATFORM_API_KEY). Each runs in the
// organization's scope, so another organization's club is a 404:
//   GET    …/organizations/:organizationId/clubs/:clubId — fetch one club
//   PATCH  …/organizations/:organizationId/clubs/:clubId — update name/status
//   DELETE …/organizations/:organizationId/clubs/:clubId — delete a club and
//          all of its data. 409 for the Default Club, and while a member
//          belongs to no other club (every assigned user needs one).
export const Route = createFileRoute(
  "/api/platform/organizations/$organizationId/clubs/$clubId/"
)({
  server: {
    handlers: {
      GET: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const record = await inOrganization(params.organizationId, () =>
            getClubRecord(params.clubId)
          )
          if (!record) throw new ApiError(404, "Club not found.")
          return Response.json(record)
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      PATCH: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const data = clubPatchInput.parse(await readJsonBody(request))
          return Response.json(
            await inOrganization(params.organizationId, () =>
              updateClubRecord({ id: params.clubId, ...data })
            )
          )
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      DELETE: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          return Response.json(
            await inOrganization(params.organizationId, () =>
              deleteClubRecord(params.clubId)
            )
          )
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
