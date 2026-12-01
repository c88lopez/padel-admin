import { describe, expect, it } from "vitest"
import {
  isValidOrganizationSlug,
  organizationSlugFromHost,
} from "./organizations"

describe("organizationSlugFromHost", () => {
  it("reads the subdomain of the base domain", () => {
    expect(
      organizationSlugFromHost("kobra.padel-admin.com", "padel-admin.com")
    ).toBe("kobra")
    expect(organizationSlugFromHost("default.localhost", "localhost")).toBe(
      "default"
    )
  })

  it("ignores the port", () => {
    expect(
      organizationSlugFromHost("default.localhost:3003", "localhost")
    ).toBe("default")
    expect(
      organizationSlugFromHost(
        "default.homelab.home.arpa:30084",
        "homelab.home.arpa"
      )
    ).toBe("default")
  })

  it("ignores case and a trailing dot", () => {
    expect(
      organizationSlugFromHost("Kobra.Padel-Admin.COM", "padel-admin.com")
    ).toBe("kobra")
    expect(
      organizationSlugFromHost("kobra.padel-admin.com.", "padel-admin.com")
    ).toBe("kobra")
  })

  it("has no organization on the bare base domain", () => {
    expect(
      organizationSlugFromHost("padel-admin.com", "padel-admin.com")
    ).toBeNull()
    expect(organizationSlugFromHost("localhost:3003", "localhost")).toBeNull()
  })

  it("refuses nested subdomains", () => {
    expect(
      organizationSlugFromHost("a.b.padel-admin.com", "padel-admin.com")
    ).toBeNull()
  })

  it("refuses other domains, including look-alikes", () => {
    expect(
      organizationSlugFromHost("kobra.example.com", "padel-admin.com")
    ).toBeNull()
    expect(
      organizationSlugFromHost("kobra.evilpadel-admin.com", "padel-admin.com")
    ).toBeNull()
    expect(
      organizationSlugFromHost(
        "kobra.padel-admin.com.evil.io",
        "padel-admin.com"
      )
    ).toBeNull()
  })

  it("refuses IP literals and empty hosts", () => {
    expect(organizationSlugFromHost("127.0.0.1:3003", "localhost")).toBeNull()
    expect(organizationSlugFromHost("[::1]:3003", "localhost")).toBeNull()
    expect(organizationSlugFromHost("", "localhost")).toBeNull()
    expect(organizationSlugFromHost("kobra.localhost", "")).toBeNull()
  })

  it("refuses subdomains that aren't valid slugs", () => {
    expect(organizationSlugFromHost("-kobra.localhost", "localhost")).toBeNull()
    expect(organizationSlugFromHost("ko_bra.localhost", "localhost")).toBeNull()
    expect(organizationSlugFromHost(".localhost", "localhost")).toBeNull()
  })
})

describe("isValidOrganizationSlug", () => {
  it("accepts lowercase DNS labels", () => {
    expect(isValidOrganizationSlug("kobra")).toBe(true)
    expect(isValidOrganizationSlug("club-2")).toBe(true)
    expect(isValidOrganizationSlug("a")).toBe(true)
    expect(isValidOrganizationSlug("a".repeat(63))).toBe(true)
  })

  it("refuses anything else", () => {
    for (const slug of [
      "",
      "Kobra",
      "-a",
      "a-",
      "a.b",
      "a_b",
      "ñ",
      "a".repeat(64),
    ]) {
      expect(isValidOrganizationSlug(slug)).toBe(false)
    }
  })
})
