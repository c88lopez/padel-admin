import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  listMessages,
  putSender,
  ServiceError,
} from "@/lib/communications-service.server"
import { AppError } from "@/lib/errors"

// Hoisted above the imports by vitest.
vi.mock("@/lib/logger.server", () => ({ logger: { warn: vi.fn() } }))

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
  vi.stubEnv("COMMUNICATIONS_URL", "http://service.test/")
  vi.stubEnv("COMMUNICATIONS_API_KEY", "key")
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const sender = {
  phoneNumberId: "1",
  wabaId: "2",
  displayPhone: "+54",
  label: "",
}

describe("the communications service client", () => {
  it("calls the service with its key and the tenant in the path", async () => {
    fetchMock.mockResolvedValue(Response.json({ id: "s1" }, { status: 201 }))
    await expect(putSender("org 1", "s1", sender)).resolves.toEqual({
      id: "s1",
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("http://service.test/tenants/org%201/senders/s1")
    expect(init?.method).toBe("PUT")
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer key")
    expect(JSON.parse(String(init?.body))).toEqual(sender)
  })

  it("passes a 4xx on as a ServiceError with the service's message", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ message: "phoneNumberId taken" }, { status: 409 })
    )
    const error = await putSender("o", "s", sender).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ServiceError)
    expect(error).toMatchObject({ status: 409, message: "phoneNumberId taken" })
  })

  it("reports the service as unavailable on a 5xx", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 503 }))
    const error = await putSender("o", "s", sender).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AppError)
    expect((error as AppError).code).toBe("errors.communications.unavailable")
  })

  it("reports the service as unavailable when it can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"))
    const error = await putSender("o", "s", sender).catch((e: unknown) => e)
    expect((error as AppError).code).toBe("errors.communications.unavailable")
  })

  it("is unavailable when it isn't configured", async () => {
    vi.stubEnv("COMMUNICATIONS_URL", "")
    const error = await putSender("o", "s", sender).catch((e: unknown) => e)
    expect((error as AppError).code).toBe("errors.communications.unavailable")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("filters the log by contacts on every channel and metadata", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ messages: [], nextCursor: null })
    )
    await listMessages("o", {
      contacts: [
        { channel: "whatsapp", contactId: "5491123456789" },
        { channel: "telegram", contactId: "42" },
      ],
      metadata: { campaignId: "c1" },
      cursor: "abc",
      limit: 20,
    })
    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.pathname).toBe("/tenants/o/messages")
    expect(url.searchParams.getAll("contact")).toEqual([
      "whatsapp:5491123456789",
      "telegram:42",
    ])
    expect(url.searchParams.get("metadata.campaignId")).toBe("c1")
    expect(url.searchParams.get("cursor")).toBe("abc")
    expect(url.searchParams.get("limit")).toBe("20")
  })
})
