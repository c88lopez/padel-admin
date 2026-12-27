import { describe, expect, it } from "vitest"
import {
  contactLabel,
  conversationName,
  conversationMetadata,
  messagePreview,
  optKeywordReply,
  replyWindow,
  resolveConversationClub,
} from "@/lib/conversations"

describe("resolveConversationClub", () => {
  const none = {
    replyToClubId: null,
    currentClubId: null,
    senderClubId: null,
    bookingClubIds: [],
    candidateClubIds: ["a", "b"],
  }

  it("follows the message being answered first", () => {
    expect(
      resolveConversationClub({
        ...none,
        replyToClubId: "b",
        currentClubId: "a",
      })
    ).toBe("b")
  })

  it("ignores an answered club that is no longer active", () => {
    expect(
      resolveConversationClub({
        ...none,
        replyToClubId: "gone",
        currentClubId: "a",
      })
    ).toBe("a")
  })

  it("keeps the conversation's club, then the one club the customer books in", () => {
    expect(resolveConversationClub({ ...none, currentClubId: "a" })).toBe("a")
    expect(
      resolveConversationClub({ ...none, bookingClubIds: ["b", "b", "x"] })
    ).toBe("b")
  })

  it("starts with the club whose number they wrote to", () => {
    const toA = { ...none, senderClubId: "a", bookingClubIds: ["b"] }
    expect(resolveConversationClub(toA)).toBe("a")
    expect(resolveConversationClub({ ...toA, currentClubId: "b" })).toBe("b")
    expect(resolveConversationClub({ ...toA, senderClubId: "gone" })).toBe("b")
  })

  it("can't tell with bookings in several clubs, unless there is only one", () => {
    expect(
      resolveConversationClub({ ...none, bookingClubIds: ["a", "b"] })
    ).toBeNull()
    expect(resolveConversationClub(none)).toBeNull()
    expect(resolveConversationClub({ ...none, candidateClubIds: ["a"] })).toBe(
      "a"
    )
  })
})

describe("replyWindow", () => {
  const now = new Date("2026-12-19T12:00:00Z")

  it("is always open on Telegram", () => {
    expect(replyWindow("telegram", null, now)).toEqual({
      open: true,
      expiresAt: null,
    })
  })

  it("is open for 24 hours after the customer's last WhatsApp message", () => {
    const last = new Date("2026-12-18T13:00:00Z")
    expect(replyWindow("whatsapp", last, now)).toEqual({
      open: true,
      expiresAt: new Date("2026-12-19T13:00:00Z"),
    })
    expect(
      replyWindow("whatsapp", new Date("2026-12-18T11:59:00Z"), now).open
    ).toBe(false)
  })

  it("is closed when the customer never wrote", () => {
    expect(replyWindow("whatsapp", null, now)).toEqual({
      open: false,
      expiresAt: null,
    })
  })
})

describe("optKeywordReply", () => {
  it("confirms each keyword and says how to undo it", () => {
    expect(optKeywordReply("opt_out", "Padel Club")).toContain("ALTA")
    expect(optKeywordReply("opt_out", "Padel Club")).toContain("Padel Club")
    expect(optKeywordReply("opt_in", "Padel Club")).toContain("BAJA")
  })
})

describe("messagePreview", () => {
  it("keeps one line", () => {
    expect(messagePreview("  Hola\n\n¿tienen  pista? ")).toBe(
      "Hola ¿tienen pista?"
    )
  })

  it("cuts long messages", () => {
    const preview = messagePreview("a".repeat(300))
    expect(preview).toHaveLength(140)
    expect(preview.endsWith("…")).toBe(true)
  })
})

describe("conversationMetadata", () => {
  it("names the purpose, club and customer", () => {
    expect(
      conversationMetadata(
        { channel: "whatsapp", contactId: "549111", customerId: "c1" },
        "assistant",
        "club1"
      )
    ).toEqual({ purpose: "assistant", clubId: "club1", customerId: "c1" })
  })

  it("adds the chat on Telegram, and leaves out what isn't known", () => {
    expect(
      conversationMetadata(
        { channel: "telegram", contactId: "42", customerId: null },
        "staff",
        null
      )
    ).toEqual({ purpose: "staff", channel: "telegram", chatId: "42" })
  })
})

describe("conversationName", () => {
  const chat = {
    channel: "whatsapp" as const,
    contactId: "5491122223333",
    contactName: "Ana WhatsApp",
    customerName: null,
  }

  it("prefers the customer, then the contact's own name", () => {
    expect(conversationName({ ...chat, customerName: "Ana Gómez" })).toBe(
      "Ana Gómez"
    )
    expect(conversationName(chat)).toBe("Ana WhatsApp")
  })

  it("falls back to the number, or the chat on Telegram", () => {
    expect(conversationName({ ...chat, contactName: "" })).toBe(
      "+5491122223333"
    )
    expect(contactLabel({ channel: "telegram", contactId: "123456" })).toBe(
      "Chat de Telegram"
    )
  })
})
