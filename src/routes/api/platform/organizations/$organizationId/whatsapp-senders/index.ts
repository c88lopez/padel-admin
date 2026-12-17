import { createFileRoute } from "@tanstack/react-router"
import { inOrganization } from "@/lib/organizations.server"
import { listSenderRecords } from "@/lib/whatsapp-senders.server"
import { apiErrorResponse, requirePlatformKey } from "@/lib/api-auth"

type Ctx = { request: Request; params: { organizationId: string } }

// Hidden platform API (app owners only, PLATFORM_API_KEY):
//   GET /api/platform/organizations/:organizationId/whatsapp-senders — the
//       organization's WhatsApp numbers (clubId null: the shared one)
export const Route = createFileRoute(
  "/api/platform/organizations/$organizationId/whatsapp-senders/"
)({
  server: {
    handlers: {
      GET: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const senders = await inOrganization(params.organizationId, () =>
            listSenderRecords()
          )
          return Response.json({ senders })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
