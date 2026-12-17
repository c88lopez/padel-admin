import { describe, expect, it } from "vitest"
import { needsOrganization } from "./tenant-scope-middleware"

describe("needsOrganization", () => {
  it("is needed by pages, server functions and the app's API", () => {
    for (const path of [
      "/",
      "/login",
      "/_serverFn/abc",
      "/api/auth/get-session",
      "/api/chat",
      "/api/users",
    ]) {
      expect(needsOrganization(path)).toBe(true)
    }
  })

  it("isn't needed by the probes, metrics, events and the platform API", () => {
    for (const path of [
      "/api/healthz",
      "/api/readyz",
      "/api/metrics",
      "/api/communications/events",
      "/api/platform/clubs",
    ]) {
      expect(needsOrganization(path)).toBe(false)
    }
  })

  it("matches the free paths exactly", () => {
    expect(needsOrganization("/api/healthz/x")).toBe(true)
    expect(needsOrganization("/api/platform")).toBe(true)
  })
})
