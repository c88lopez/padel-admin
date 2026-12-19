import { describe, expect, it } from "vitest"
import {
  LINK_TTL_DAYS,
  linkToken,
  readLinkToken,
  telegramLink,
} from "@/lib/telegram-link.server"

const SECRET = "test-secret"
const CUSTOMER = "3f2a9c1e-7b4d-4e8a-9f10-2c3d4e5f6a7b"
const NOW = new Date("2026-12-17T12:00:00Z")
const days = (n: number) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000)

describe("linkToken / readLinkToken", () => {
  it("names the customer, in what Telegram allows", () => {
    const token = linkToken(CUSTOMER, SECRET, NOW)
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(readLinkToken(token, SECRET, NOW)).toBe(CUSTOMER)
    expect(readLinkToken(token, SECRET, days(LINK_TTL_DAYS - 1))).toBe(CUSTOMER)
  })

  it("refuses an expired, forged or mangled token", () => {
    const token = linkToken(CUSTOMER, SECRET, NOW)
    expect(readLinkToken(token, SECRET, days(LINK_TTL_DAYS + 1))).toBeNull()
    expect(readLinkToken(token, "other-secret", NOW)).toBeNull()
    const flipped = (token[0] === "A" ? "B" : "A") + token.slice(1)
    expect(readLinkToken(flipped, SECRET, NOW)).toBeNull()
    expect(readLinkToken(token.slice(1), SECRET, NOW)).toBeNull()
    expect(readLinkToken("hola", SECRET, NOW)).toBeNull()
  })

  it("only takes UUIDs", () => {
    expect(() => linkToken("customer-1", SECRET, NOW)).toThrow()
  })

  it("builds the bot's start link", () => {
    expect(telegramLink("padel_bot", "abc")).toBe(
      "https://t.me/padel_bot?start=abc"
    )
  })
})
