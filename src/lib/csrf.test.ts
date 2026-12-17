import { describe, expect, it } from "vitest"
import { needsCsrfCheck } from "./csrf"

const base = {
  handlerType: "router",
  method: "POST",
  pathname: "/api/auth/sign-out",
  hasCookie: true,
}

describe("needsCsrfCheck", () => {
  it("checks every server function call", () => {
    expect(
      needsCsrfCheck({ ...base, handlerType: "serverFn", hasCookie: false })
    ).toBe(true)
  })

  it("checks unsafe requests that carry a cookie", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
      expect(needsCsrfCheck({ ...base, method })).toBe(true)
    }
    expect(needsCsrfCheck({ ...base, pathname: "/api/users" })).toBe(true)
  })

  it("skips safe methods", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(needsCsrfCheck({ ...base, method })).toBe(false)
    }
  })

  it("skips requests without a cookie, like Bearer-token callers", () => {
    expect(needsCsrfCheck({ ...base, hasCookie: false })).toBe(false)
  })

  it("skips the platform API, which never reads a session", () => {
    expect(needsCsrfCheck({ ...base, pathname: "/api/platform/clubs" })).toBe(
      false
    )
  })

  it("skips the communications service's signed events", () => {
    expect(
      needsCsrfCheck({ ...base, pathname: "/api/communications/events" })
    ).toBe(false)
  })
})
