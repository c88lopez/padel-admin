import { createFileRoute } from "@tanstack/react-router"
import {
  getOrganizationRecord,
  organizationPatchInput,
  updateOrganizationRecord,
} from "@/lib/organizations.server"
import {
  apiErrorResponse,
  readJsonBody,
  requirePlatformKey,
} from "@/lib/api-auth"
import { ApiError } from "@/lib/api-error"

type Ctx = { request: Request; params: { organizationId: string } }

// Hidden platform API (app owners only, PLATFORM_API_KEY):
//   GET   /api/platform/organizations/:organizationId — fetch one
//   PATCH /api/platform/organizations/:organizationId — change its name, slug
//         or status (partial). A new slug moves it to a new host; an inactive
//         organization's host answers 404.
export const Route = createFileRoute(
  "/api/platform/organizations/$organizationId/"
)({
  server: {
    handlers: {
      GET: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const record = await getOrganizationRecord(params.organizationId)
          if (!record) throw new ApiError(404, "Organization not found.")
          return Response.json(record)
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      PATCH: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const data = organizationPatchInput.parse(await readJsonBody(request))
          return Response.json(
            await updateOrganizationRecord(params.organizationId, data)
          )
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
