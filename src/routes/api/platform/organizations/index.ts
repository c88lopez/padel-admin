import { createFileRoute } from "@tanstack/react-router"
import { createOrganizationRecord } from "@/lib/organization-provisioning.server"
import {
  listOrganizationRecords,
  organizationInput,
} from "@/lib/organizations.server"
import {
  apiErrorResponse,
  readJsonBody,
  requirePlatformKey,
} from "@/lib/api-auth"

// Hidden platform API (app owners only, PLATFORM_API_KEY):
//   GET  /api/platform/organizations — list every organization
//   POST /api/platform/organizations — create one with its first Owner:
//        { slug, name, owner: { name, email, password } }. It's used at
//        <slug>.<APP_BASE_URL host>; its clubs are created under
//        …/organizations/:organizationId/clubs.
export const Route = createFileRoute("/api/platform/organizations/")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        try {
          requirePlatformKey(request)
          return Response.json(await listOrganizationRecords())
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      POST: async ({ request }: { request: Request }) => {
        try {
          requirePlatformKey(request)
          const data = organizationInput.parse(await readJsonBody(request))
          return Response.json(await createOrganizationRecord(data), {
            status: 201,
          })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
