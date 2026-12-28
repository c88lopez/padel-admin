import { createFileRoute } from "@tanstack/react-router"
import { inOrganization } from "@/lib/organizations.server"
import {
  botInput,
  deleteTelegramBotRecord,
  getTelegramBot,
  putTelegramBotRecord,
} from "@/lib/telegram.server"
import {
  apiErrorResponse,
  readJsonBody,
  requirePlatformKey,
} from "@/lib/api-auth"
import { ApiError } from "@/lib/api-error"

type Ctx = { request: Request; params: { organizationId: string } }

// Hidden platform API (app owners only, PLATFORM_API_KEY):
//   GET    /api/platform/organizations/:organizationId/telegram-bot
//          the organization's bot ({ id, username, label }), or 404
//   PUT    …/telegram-bot { botToken, label? }
//          registers the bot (from @BotFather) in the communications service,
//          which checks the token and starts polling it; 201 when new, 400
//          when Telegram refuses the token. One bot per organization: a PUT
//          with another token replaces it.
//   DELETE …/telegram-bot  removes it and its customers' links (409 once it
//          has messages)
export const Route = createFileRoute(
  "/api/platform/organizations/$organizationId/telegram-bot"
)({
  server: {
    handlers: {
      GET: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const bot = await inOrganization(params.organizationId, () =>
            getTelegramBot()
          )
          if (!bot)
            throw new ApiError(404, "The organization has no Telegram bot.")
          return Response.json(bot)
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      PUT: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          const input = botInput.parse(await readJsonBody(request))
          const { bot, created } = await inOrganization(
            params.organizationId,
            () => putTelegramBotRecord(input)
          )
          return Response.json(bot, { status: created ? 201 : 200 })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
      DELETE: async ({ request, params }: Ctx) => {
        try {
          requirePlatformKey(request)
          await inOrganization(params.organizationId, () =>
            deleteTelegramBotRecord()
          )
          return new Response(null, { status: 204 })
        } catch (error) {
          return apiErrorResponse(error)
        }
      },
    },
  },
})
