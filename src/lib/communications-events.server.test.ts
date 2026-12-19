import { describe, expect, it, vi } from "vitest"
import {
  blockedTelegramChat,
  eventSignature,
  handleServiceEvent,
  serviceEvent,
  verifyEventSignature,
} from "@/lib/communications-events.server"
import { applyTemplateStatus } from "@/lib/message-templates.server"
import { handleTelegramMessage, unlinkBlockedChat } from "@/lib/telegram.server"

// Hoisted above the imports by vitest.
vi.mock("@/lib/message-templates.server", () => ({
  applyTemplateStatus: vi.fn(() => Promise.resolve("applied")),
}))
vi.mock("@/lib/logger.server", () => ({ logger: { info: vi.fn() } }))
vi.mock("@/lib/telegram.server", async () => {
  const { z } = await import("zod")
  return {
    receivedTelegramMessage: z.object({
      id: z.string(),
      channel: z.literal("telegram"),
    }),
    handleTelegramMessage: vi.fn(() => Promise.resolve()),
    unlinkBlockedChat: vi.fn(() => Promise.resolve()),
  }
})

const secret = "s3cret"
const body = '{"id":"e1"}'
const now = 1_800_000_000_000
const ts = String(now / 1000)

describe("verifyEventSignature", () => {
  // The service's src/events/signing.ts computes the same.
  it("matches the service's signature format", () => {
    expect(eventSignature("k", 1, "b")).toBe(
      "sha256=2946e37a45bb02a0bf1bf1a7d9219543801fedd301f9f485aebd72c928639bea"
    )
  })

  it("accepts a body signed with the secret", () => {
    const header = eventSignature(secret, now / 1000, body)
    expect(verifyEventSignature(secret, body, ts, header, now)).toBe(true)
  })

  it("refuses another secret, body or timestamp", () => {
    const header = eventSignature(secret, now / 1000, body)
    expect(verifyEventSignature("other", body, ts, header, now)).toBe(false)
    expect(verifyEventSignature(secret, '{"id":"e2"}', ts, header, now)).toBe(
      false
    )
    expect(
      verifyEventSignature(secret, body, String(now / 1000 + 1), header, now)
    ).toBe(false)
  })

  it("refuses deliveries older or newer than 5 minutes", () => {
    const old = now / 1000 - 301
    const header = eventSignature(secret, old, body)
    expect(verifyEventSignature(secret, body, String(old), header, now)).toBe(
      false
    )
  })

  it("refuses missing or malformed headers", () => {
    const header = eventSignature(secret, now / 1000, body)
    expect(verifyEventSignature(secret, body, null, header, now)).toBe(false)
    expect(verifyEventSignature(secret, body, ts, null, now)).toBe(false)
    expect(verifyEventSignature(secret, body, "soon", header, now)).toBe(false)
    expect(verifyEventSignature(secret, body, ts, "sha256=00", now)).toBe(false)
  })
})

describe("handleServiceEvent", () => {
  it("applies a template's status", async () => {
    const event = serviceEvent.parse({
      id: "template.status.t1.approved",
      type: "template.status",
      tenantId: "org-1",
      occurredAt: "2026-12-16T10:00:00.000Z",
      data: {
        templateId: "t1",
        status: "approved",
        category: "utility",
        rejectionReason: null,
      },
    })
    await handleServiceEvent(event)
    expect(applyTemplateStatus).toHaveBeenCalledWith({
      serviceTemplateId: "t1",
      status: "approved",
      category: "utility",
      rejectionReason: null,
      at: new Date("2026-12-16T10:00:00.000Z"),
    })
  })

  it("asks for the event again when the template isn't saved yet", async () => {
    vi.mocked(applyTemplateStatus).mockResolvedValueOnce("unknown")
    const event = serviceEvent.parse({
      id: "template.status.t2.rejected",
      type: "template.status",
      tenantId: "org-1",
      occurredAt: "2026-12-16T10:00:00.000Z",
      data: {
        templateId: "t2",
        status: "rejected",
        category: "marketing",
        rejectionReason: "Duplicate name",
      },
    })
    await expect(handleServiceEvent(event)).rejects.toMatchObject({
      status: 409,
    })
  })

  it("acknowledges message events without acting yet", async () => {
    vi.mocked(applyTemplateStatus).mockClear()
    const event = serviceEvent.parse({
      id: "message.received.m1",
      type: "message.received",
      tenantId: "org-1",
      occurredAt: "2026-12-16T10:00:00.000Z",
      data: { message: { id: "m1" }, replyTo: null },
    })
    await handleServiceEvent(event)
    expect(applyTemplateStatus).not.toHaveBeenCalled()
  })

  it("refuses unknown event types", () => {
    expect(() =>
      serviceEvent.parse({
        id: "x",
        type: "other",
        tenantId: "o",
        occurredAt: "2026-12-16T10:00:00.000Z",
        data: {},
      })
    ).toThrow()
  })
})

describe("blockedTelegramChat", () => {
  const failed = {
    status: "failed",
    error: "Forbidden: bot was blocked by the user",
    metadata: { channel: "telegram", chatId: "42" },
  }

  it("names the chat of a Telegram message refused for good", () => {
    expect(blockedTelegramChat(failed)).toBe("42")
  })

  it("ignores other failures, statuses and channels", () => {
    expect(
      blockedTelegramChat({ ...failed, error: "Bad Request: chat not found" })
    ).toBeNull()
    expect(blockedTelegramChat({ ...failed, status: "sent" })).toBeNull()
    expect(
      blockedTelegramChat({ ...failed, metadata: { campaignId: "c1" } })
    ).toBeNull()
  })
})

describe("handleServiceEvent, Telegram", () => {
  const envelope = {
    id: "e1",
    tenantId: "o1",
    occurredAt: new Date("2026-12-17T12:00:00Z"),
  }

  it("hands Telegram messages to the bot, and only those", async () => {
    await handleServiceEvent({
      ...envelope,
      type: "message.received",
      data: { message: { id: "m1", channel: "telegram" } },
    })
    await handleServiceEvent({
      ...envelope,
      type: "message.received",
      data: { message: { id: "m2", channel: "whatsapp" } },
    })
    expect(handleTelegramMessage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(handleTelegramMessage).mock.calls[0][0]).toMatchObject({
      id: "m1",
    })
  })

  it("unlinks a chat that blocked the bot", async () => {
    await handleServiceEvent({
      ...envelope,
      type: "message.status",
      data: {
        status: "failed",
        error: "Forbidden: bot was blocked by the user",
        metadata: { channel: "telegram", chatId: "42" },
      },
    })
    expect(unlinkBlockedChat).toHaveBeenCalledWith("42")
  })
})
