import { describe, expect, it } from "vitest"
import { clubAvatarStyle, initialsFromName } from "@/lib/club-avatar"
import { accentColor } from "@/lib/ui-settings"

describe("initialsFromName", () => {
  it("takes the first letter of the first two words", () => {
    expect(initialsFromName("Default Club")).toBe("DC")
    expect(initialsFromName("north branch padel")).toBe("NB")
  })

  it("handles a single word and extra spaces", () => {
    expect(initialsFromName("Chance")).toBe("C")
    expect(initialsFromName("  Club   Norte ")).toBe("CN")
  })

  it("falls back to ? without a name", () => {
    expect(initialsFromName("")).toBe("?")
    expect(initialsFromName(null)).toBe("?")
    expect(initialsFromName(undefined)).toBe("?")
  })
})

describe("clubAvatarStyle", () => {
  it("paints the avatar in the club's accent", () => {
    const blue = accentColor("blue")
    expect(clubAvatarStyle("blue")).toEqual({
      backgroundColor: blue.swatch,
      color: blue.primaryForeground,
    })
  })

  it("uses the default accent for an unknown or missing one", () => {
    expect(clubAvatarStyle(null)).toEqual(clubAvatarStyle("nope"))
  })
})
