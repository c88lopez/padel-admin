import { createHmac, timingSafeEqual } from "node:crypto"

// A customer's personal Telegram link, https://t.me/<bot>?start=<token>:
// opening it sends the bot "/start <token>", which links that chat to the
// customer. The token is the customer's id and when it was made, signed, in
// 43 characters of base64url (Telegram allows 64 of [A-Za-z0-9_-]). It
// expires, since staff may send it over WhatsApp, where it can be forwarded.
// Pure (server-only for node:crypto); unit-tested.

export const LINK_TTL_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
const MAC_BYTES = 12
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function mac(secret: string, payload: Buffer): Buffer {
  return createHmac("sha256", secret)
    .update("telegram-link:")
    .update(payload)
    .digest()
    .subarray(0, MAC_BYTES)
}

/** The token for a customer (their id must be a UUID, as the app makes them). */
export function linkToken(
  customerId: string,
  secret: string,
  now = new Date()
): string {
  if (!UUID.test(customerId)) throw new Error("customer ids are UUIDs")
  const issued = Buffer.alloc(4)
  issued.writeUInt32BE(Math.floor(now.getTime() / 1000))
  const payload = Buffer.concat([
    Buffer.from(customerId.replace(/-/g, ""), "hex"),
    issued,
  ])
  return Buffer.concat([payload, mac(secret, payload)]).toString("base64url")
}

/** The customer a token names, or null when it's forged, mangled or expired. */
export function readLinkToken(
  token: string,
  secret: string,
  now = new Date()
): string | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null
  const raw = Buffer.from(token, "base64url")
  if (raw.length !== 20 + MAC_BYTES) return null
  const payload = raw.subarray(0, 20)
  const given = raw.subarray(20)
  if (!timingSafeEqual(given, mac(secret, payload))) return null
  const issuedMs = payload.readUInt32BE(16) * 1000
  if (now.getTime() - issuedMs > LINK_TTL_DAYS * DAY_MS) return null
  const hex = payload.subarray(0, 16).toString("hex")
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-")
}

/** The link that opens the bot with the customer's token. */
export function telegramLink(username: string, token: string): string {
  return `https://t.me/${username}?start=${token}`
}
