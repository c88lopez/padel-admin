import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ACCENT_COLORS,
  DEFAULT_UI_SETTINGS,
  accentColor,
  applyUiSettings,
  getUiSettingsInitScript,
  resolveUiSettings,
} from "./ui-settings"

function prefersDark(matches: boolean) {
  vi.spyOn(window, "matchMedia").mockReturnValue({
    matches,
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  } as MediaQueryList)
}

function resetDomState() {
  const root = document.documentElement
  root.classList.remove("dark")
  root.style.cssText = ""
}

beforeEach(() => {
  resetDomState()
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query.includes("dark"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  resetDomState()
})

describe("resolveUiSettings", () => {
  it("takes theme and font size from the user and the accent from the club", () => {
    expect(
      resolveUiSettings({ theme: "dark", fontSize: "lg" }, "violet")
    ).toEqual({ theme: "dark", fontSize: "lg", accent: "violet" })
  })

  it("falls back to the defaults without a user or for unknown values", () => {
    expect(resolveUiSettings(null, null)).toEqual(DEFAULT_UI_SETTINGS)
    expect(
      resolveUiSettings({ theme: "sepia", fontSize: "huge" }, "plaid")
    ).toEqual(DEFAULT_UI_SETTINGS)
  })
})

describe("accentColor", () => {
  it("finds an accent by key and defaults to the first one", () => {
    expect(accentColor("blue").key).toBe("blue")
    expect(accentColor("missing")).toBe(ACCENT_COLORS[0])
    expect(accentColor(null)).toBe(ACCENT_COLORS[0])
  })
})

describe("applyUiSettings", () => {
  it("applies theme, accent and font size to document root", () => {
    applyUiSettings({ theme: "dark", accent: "blue", fontSize: "xl" })
    const root = document.documentElement
    const accent = accentColor("blue")

    expect(root.classList.contains("dark")).toBe(true)
    expect(root.style.getPropertyValue("--primary")).toBe(accent.primary)
    expect(root.style.getPropertyValue("--primary-foreground")).toBe(
      accent.primaryForeground
    )
    // The item hover/focus highlight (`--accent`) must track the active accent.
    expect(root.style.getPropertyValue("--accent")).toBe(accent.primary)
    expect(root.style.getPropertyValue("--accent-foreground")).toBe(
      accent.primaryForeground
    )
    expect(root.style.getPropertyValue("--chart-1")).toBe(accent.chart[0])
    // The surface tints in styles.css read the club's hue.
    expect(root.style.getPropertyValue("--brand-hue")).toBe("262.9")
    expect(root.style.fontSize).toBe("20px")
  })

  it("follows the system for the system theme", () => {
    prefersDark(false)
    applyUiSettings({ ...DEFAULT_UI_SETTINGS, theme: "system" })
    expect(document.documentElement.classList.contains("dark")).toBe(false)

    prefersDark(true)
    applyUiSettings({ ...DEFAULT_UI_SETTINGS, theme: "system" })
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })
})

describe("getUiSettingsInitScript", () => {
  it("applies the given settings before first paint, like applyUiSettings", () => {
    prefersDark(true)
    const settings = {
      theme: "system",
      accent: "rose",
      fontSize: "lg",
    } as const
    new Function(getUiSettingsInitScript(settings))()
    const fromScript = document.documentElement.style.cssText
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(document.documentElement.style.fontSize).toBe("18px")
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe(
      accentColor("rose").primary
    )

    resetDomState()
    applyUiSettings(settings)
    expect(document.documentElement.style.cssText).toBe(fromScript)
  })

  it("can't be closed early by a stored value", () => {
    const script = getUiSettingsInitScript({
      ...DEFAULT_UI_SETTINGS,
      accent: "</script><script>alert(1)</script>",
    })
    expect(script).not.toContain("</")
  })
})
