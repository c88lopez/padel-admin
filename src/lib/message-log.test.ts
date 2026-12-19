import { describe, expect, it } from "vitest"
import {
  deliveryCounts,
  messageKindLabel,
  metadataString,
} from "@/lib/message-log"

describe("deliveryCounts", () => {
  it("counts each stage with the later ones", () => {
    expect(
      deliveryCounts(["queued", "sent", "delivered", "read", "read", "failed"])
    ).toEqual({
      total: 6,
      queued: 1,
      sent: 4,
      delivered: 3,
      read: 2,
      failed: 1,
    })
  })

  it("is all zeros with no messages", () => {
    expect(deliveryCounts([]).total).toBe(0)
  })
})

describe("messageKindLabel", () => {
  it("names what padel-admin sent", () => {
    expect(messageKindLabel("out", "broadcast")).toBe("Envío")
    expect(messageKindLabel("out", "reminder")).toBe("Recordatorio")
    expect(messageKindLabel("out", "telegram_bot")).toBe("Bot de Telegram")
  })

  it("calls everything the customer wrote a reply", () => {
    expect(messageKindLabel("in", undefined)).toBe("Respuesta")
  })

  it("falls back for untagged messages", () => {
    expect(messageKindLabel("out", "other")).toBe("Mensaje")
    expect(messageKindLabel("out", undefined)).toBe("Mensaje")
  })
})

describe("metadataString", () => {
  it("reads string values only", () => {
    expect(metadataString({ a: "x", b: 1 }, "a")).toBe("x")
    expect(metadataString({ a: "x", b: 1 }, "b")).toBeUndefined()
    expect(metadataString(null, "a")).toBeUndefined()
    expect(metadataString(["a"], "0")).toBeUndefined()
  })
})
