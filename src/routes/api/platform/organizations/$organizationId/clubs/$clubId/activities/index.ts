import { createFileRoute } from "@tanstack/react-router"
import { withClubScope } from "@/db/tenant"
import { inOrganization } from "@/lib/organizations.server"
import { getClubRecord } from "@/lib/clubs.server"
import { listActivityRecords } from "@/lib/activities.server"
import { ACTIVITY_TEMPLATES } from "@/lib/activities/templates"
import { apiErrorResponse, requirePlatformKey } from "@/lib/api-auth"
import { ApiError } from "@/lib/api-error"

type Ctx = {
  request: Request
  params: { organizationId: string; clubId: string }
}

// Hidden platform API (app owners only, PLATFORM_API_KEY):
//   GET /api/platform/organizations/:organizationId/clubs/:clubId/activities — the club's activities plus
//   every template and whether it can be enabled yet.
export const Route = createFileRoute(
  "/api/platform/organizations/$organizationId/clubs/$clubId/activities/"
)({
  server: {
    handlers: {
      GET: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const { club, activities } = await inOrganization(
            params.organizationId,
            async () => {
              const found = await getClubRecord(params.clubId)
              if (!found) throw new ApiError(404, "Club not found.")
              return {
                club: found,
                activities: await withClubScope(found.id, () =>
                  listActivityRecords(found.id)
                ),
              }
            }
          )
          return Response.json({
            club: { id: club.id, name: club.name },
            activities,
            templates: ACTIVITY_TEMPLATES.map((template) => ({
              key: template.key,
              available: template.available,
              blocks: template.blocks,
            })),
          })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
