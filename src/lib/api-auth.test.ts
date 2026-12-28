import { DrizzleQueryError } from "drizzle-orm"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { ApiError } from "@/lib/api-error"

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  can: vi.fn(),
  logError: vi.fn(),
}))

vi.mock("@/lib/logger.server", () => ({
  logger: { error: mocks.logError },
}))

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: mocks.getSession } },
}))

vi.mock("@/lib/permissions", () => ({
  can: mocks.can,
}))

const { apiErrorResponse, readJsonBody, requireApiAccess, requirePlatformKey } =
  await import("./api-auth")

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.ADMIN_API_KEY
  delete process.env.PLATFORM_API_KEY
})

describe("requireApiAccess", () => {
  it("accepts a matching bearer token", async () => {
    process.env.ADMIN_API_KEY = "secret-token"
    const request = new Request("http://localhost/api", {
      headers: { authorization: "Bearer secret-token" },
    })

    await expect(
      requireApiAccess(request, "customers:manage")
    ).resolves.toBeUndefined()
    expect(mocks.getSession).not.toHaveBeenCalled()
  })

  it("rejects an invalid bearer token", async () => {
    process.env.ADMIN_API_KEY = "secret-token"
    const request = new Request("http://localhost/api", {
      headers: { authorization: "Bearer nope" },
    })

    await expect(
      requireApiAccess(request, "customers:manage")
    ).rejects.toMatchObject({ status: 401, message: "Invalid API key." })
  })

  it("rejects bearer auth when API key auth is disabled", async () => {
    const request = new Request("http://localhost/api", {
      headers: { authorization: "Bearer whatever" },
    })

    await expect(
      requireApiAccess(request, "customers:manage")
    ).rejects.toMatchObject({ status: 401, message: "Invalid API key." })
  })

  it("falls back to session auth and rejects missing/archived sessions", async () => {
    const request = new Request("http://localhost/api")

    mocks.getSession.mockResolvedValueOnce(null)
    await expect(
      requireApiAccess(request, "customers:manage")
    ).rejects.toMatchObject({ status: 401, message: "Unauthorized." })

    mocks.getSession.mockResolvedValueOnce({
      user: { status: "archived", role: "Owner" },
    })
    await expect(
      requireApiAccess(request, "customers:manage")
    ).rejects.toMatchObject({ status: 401, message: "Unauthorized." })
  })

  it("enforces role permissions for session-based callers", async () => {
    const request = new Request("http://localhost/api")
    mocks.getSession.mockResolvedValue({
      user: { status: "active", role: "Front Desk" },
    })

    mocks.can.mockReturnValueOnce(false)
    await expect(
      requireApiAccess(request, "settings:manage")
    ).rejects.toMatchObject({ status: 403, message: "Forbidden." })

    mocks.can.mockReturnValueOnce(true)
    await expect(
      requireApiAccess(request, "customers:manage")
    ).resolves.toBeUndefined()
  })
})

describe("readJsonBody", () => {
  it("parses valid JSON payloads", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      body: JSON.stringify({ ok: true }),
      headers: { "content-type": "application/json" },
    })
    await expect(readJsonBody(request)).resolves.toEqual({ ok: true })
  })

  it("maps malformed JSON to a 400 ApiError", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      body: "{not-json",
      headers: { "content-type": "application/json" },
    })
    await expect(readJsonBody(request)).rejects.toMatchObject({
      status: 400,
      message: "Invalid JSON body.",
    })
  })
})

describe("apiErrorResponse", () => {
  it("formats ApiError responses", async () => {
    const response = apiErrorResponse(new ApiError(418, "teapot"))
    expect(response.status).toBe(418)
    await expect(response.json()).resolves.toEqual({ error: "teapot" })
  })

  it("formats zod validation errors as 400", async () => {
    const parsed = z.object({ name: z.string() }).safeParse({ name: 123 })
    expect(parsed.success).toBe(false)
    const response = apiErrorResponse(parsed.error)

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      error: "Invalid input.",
    })
  })

  it("maps known domain message patterns to status codes", async () => {
    const notFound = apiErrorResponse(new Error("Club not found"))
    expect(notFound.status).toBe(404)
    await expect(notFound.json()).resolves.toEqual({ error: "Club not found" })

    const conflict = apiErrorResponse(
      new Error("Reservation cannot be deleted")
    )
    expect(conflict.status).toBe(409)
    await expect(conflict.json()).resolves.toEqual({
      error: "Reservation cannot be deleted",
    })

    const duplicate = apiErrorResponse(
      new Error("An organization with this slug already exists.")
    )
    expect(duplicate.status).toBe(409)
  })

  it("falls back to a generic 500 for unknown errors and logs them", async () => {
    const error = new Error("connection refused")
    const response = apiErrorResponse(error)
    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({
      error: "Internal server error.",
    })
    expect(mocks.logError).toHaveBeenCalledWith(
      { err: error, db: undefined },
      "unhandled API error"
    )
  })

  it("hides failed queries from the caller and logs the Postgres details", async () => {
    const cause = Object.assign(new Error("duplicate key value"), {
      code: "23505",
      detail: "Key (slug)=(x4) already exists.",
      constraint: "club_slug_unique",
      table: "club",
    })
    const error = new DrizzleQueryError(
      'insert into "club" ("name") values ($1) -- not found',
      ["X4"],
      cause
    )
    const response = apiErrorResponse(error)

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({
      error: "Internal server error.",
    })
    expect(mocks.logError).toHaveBeenCalledWith(
      {
        err: error,
        db: {
          code: "23505",
          detail: "Key (slug)=(x4) already exists.",
          constraint: "club_slug_unique",
          table: "club",
          column: undefined,
        },
      },
      "unhandled API error"
    )
  })

  it("does not log expected errors", () => {
    apiErrorResponse(new ApiError(401, "Unauthorized."))
    apiErrorResponse(new Error("Club not found."))
    expect(mocks.logError).not.toHaveBeenCalled()
  })
})

describe("requirePlatformKey", () => {
  function withToken(token?: string) {
    return new Request("http://localhost/api/platform", {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    })
  }

  it("accepts the platform key", () => {
    process.env.PLATFORM_API_KEY = "owner-key"
    expect(() => requirePlatformKey(withToken("owner-key"))).not.toThrow()
  })

  it("answers 404 for a wrong or missing key so the API stays hidden", () => {
    process.env.PLATFORM_API_KEY = "owner-key"
    for (const request of [withToken("nope"), withToken()]) {
      expect(() => requirePlatformKey(request)).toThrow(
        expect.objectContaining({ status: 404, message: "Not found." })
      )
    }
  })

  it("is disabled when no platform key is configured", () => {
    expect(() => requirePlatformKey(withToken("anything"))).toThrow(
      expect.objectContaining({ status: 404 })
    )
  })

  it("does not accept the admin API key or a session", () => {
    process.env.PLATFORM_API_KEY = "owner-key"
    process.env.ADMIN_API_KEY = "admin-key"
    expect(() => requirePlatformKey(withToken("admin-key"))).toThrow(
      expect.objectContaining({ status: 404 })
    )
    expect(mocks.getSession).not.toHaveBeenCalled()
  })
})
