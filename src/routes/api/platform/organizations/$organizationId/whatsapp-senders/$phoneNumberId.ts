import { createFileRoute } from "@tanstack/react-router"
import { inOrganization } from "@/lib/organizations.server"
import {
  deleteSenderRecord,
  phoneNumberIdParam,
  putSenderRecord,
  senderInput,
} from "@/lib/whatsapp-senders.server"
import {
  apiErrorResponse,
  readJsonBody,
  requirePlatformKey,
} from "@/lib/api-auth"

type Ctx = {
  request: Request
  params: { organizationId: string; phoneNumberId: string }
}

// Hidden platform API (app owners only, PLATFORM_API_KEY):
//   PUT    /api/platform/organizations/:organizationId/whatsapp-senders/:phoneNumberId
//          { wabaId, displayPhone, label?, clubId?: string | null }
//          registers a number (Meta's phone number id) in the communications
//          service, as a club's own number (clubId) or the one for every
//          club (null, the default); 201 when new, 409 when there already is
//          one or it's in another WhatsApp Business Account
//   DELETE …/:phoneNumberId  removes it (409 once it has messages)
export const Route = createFileRoute(
  "/api/platform/organizations/$organizationId/whatsapp-senders/$phoneNumberId"
)({
  server: {
    handlers: {
      PUT: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const phoneNumberId = phoneNumberIdParam.parse(params.phoneNumberId)
          const input = senderInput.parse(await readJsonBody(request))
          const { sender, created } = await inOrganization(
            params.organizationId,
            () => putSenderRecord(phoneNumberId, input)
          )
          return Response.json(sender, { status: created ? 201 : 200 })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      DELETE: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const phoneNumberId = phoneNumberIdParam.parse(params.phoneNumberId)
          await inOrganization(params.organizationId, () =>
            deleteSenderRecord(phoneNumberId)
          )
          return new Response(null, { status: 204 })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
