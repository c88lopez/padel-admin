import { describe, expect, it } from "vitest"
import {
  organizationHostPattern,
  organizationOrigin,
  parseAppBaseUrl,
} from "./app-url"

describe("parseAppBaseUrl", () => {
  it("defaults to the dev server", () => {
    expect(parseAppBaseUrl(undefined)).toEqual({
      protocol: "http",
      baseDomain: "localhost",
      port: "3003",
    })
    expect(parseAppBaseUrl("")).toEqual(parseAppBaseUrl(undefined))
  })

  it("reads the protocol, host and port", () => {
    expect(parseAppBaseUrl("http://homelab.home.arpa:30084")).toEqual({
      protocol: "http",
      baseDomain: "homelab.home.arpa",
      port: "30084",
    })
    expect(parseAppBaseUrl("https://padel-admin.com/")).toEqual({
      protocol: "https",
      baseDomain: "padel-admin.com",
      port: "",
    })
  })

  it("refuses other protocols and non-URLs", () => {
    expect(() => parseAppBaseUrl("ftp://padel-admin.com")).toThrow()
    expect(() => parseAppBaseUrl("padel-admin.com")).toThrow()
  })
})

describe("organization hosts", () => {
  it("keeps the port when there is one", () => {
    const dev = parseAppBaseUrl("http://localhost:3003")
    expect(organizationHostPattern(dev)).toBe("*.localhost:3003")
    expect(organizationOrigin(dev, "default")).toBe(
      "http://default.localhost:3003"
    )
  })

  it("leaves out a default port", () => {
    const prod = parseAppBaseUrl("https://padel-admin.com")
    expect(organizationHostPattern(prod)).toBe("*.padel-admin.com")
    expect(organizationOrigin(prod, "kobra")).toBe(
      "https://kobra.padel-admin.com"
    )
  })
})
