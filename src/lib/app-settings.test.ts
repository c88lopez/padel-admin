import { describe, expect, it } from "vitest"
import {
  clampNumber,
  DEFAULT_APP_SETTINGS,
  formatCurrency,
  formatHour,
  formatTimeRange,
  formatTimeString,
  generateTempPassword,
  getCurrencySymbol,
  passwordPolicyError,
  withNotificationDefaults,
} from "./app-settings"
import type { SecuritySettings } from "./app-settings"

describe("formatCurrency", () => {
  it("formats amounts in Spanish with a $ symbol and two decimals", () => {
    expect(formatCurrency(1234.5)).toBe("$1.234,50")
    expect(formatCurrency(0)).toBe("$0,00")
    expect(formatCurrency(1234.5, 0)).toBe("$1.235")
  })
})

describe("getCurrencySymbol", () => {
  it("returns the dollar sign", () => {
    expect(getCurrencySymbol()).toBe("$")
  })
})

describe("formatTimeString", () => {
  it("keeps 24h format unchanged", () => {
    expect(formatTimeString("09:30", "24h")).toBe("09:30")
  })

  it("converts to 12h with AM/PM", () => {
    expect(formatTimeString("09:30", "12h")).toBe("9:30 AM")
    expect(formatTimeString("13:05", "12h")).toBe("1:05 PM")
    expect(formatTimeString("00:00", "12h")).toBe("12:00 AM")
    expect(formatTimeString("12:00", "12h")).toBe("12:00 PM")
  })

  it("returns the input untouched when it is not a valid time", () => {
    expect(formatTimeString("n/a", "12h")).toBe("n/a")
  })
})

describe("formatTimeRange", () => {
  it("formats both ends of a range", () => {
    expect(formatTimeRange("09:00 – 10:30", "12h")).toBe("9:00 AM – 10:30 AM")
  })

  it("returns the input when the separator is missing", () => {
    expect(formatTimeRange("09:00", "12h")).toBe("09:00")
  })
})

describe("formatHour", () => {
  it("pads 24h hours", () => {
    expect(formatHour(9, "24h")).toBe("09:00")
  })

  it("uses AM/PM for 12h", () => {
    expect(formatHour(13, "12h")).toBe("1 PM")
    expect(formatHour(0, "12h")).toBe("12 AM")
  })
})

describe("clampNumber", () => {
  it("parses valid numbers", () => {
    expect(clampNumber("5", 0)).toBe(5)
  })

  it("clamps below the minimum", () => {
    expect(clampNumber("-3", 0)).toBe(0)
  })

  it("clamps above the maximum", () => {
    expect(clampNumber("100", 0, 50)).toBe(50)
  })

  it("falls back to the minimum for non-numeric input", () => {
    expect(clampNumber("abc", 6)).toBe(6)
  })
})

const POLICY: SecuritySettings = {
  ...DEFAULT_APP_SETTINGS.security,
  passwordMinLength: 10,
  passwordRequireUppercase: true,
  passwordRequireNumber: true,
  passwordRequireSymbol: true,
}

describe("passwordPolicyError", () => {
  it("accepts a password that meets every rule", () => {
    expect(passwordPolicyError(POLICY, "Secreta-123")).toBeNull()
  })

  it("names the first rule a password breaks", () => {
    expect(passwordPolicyError(POLICY, "Corta-1")).toBe(
      "La contraseña debe tener al menos 10 caracteres."
    )
    expect(passwordPolicyError(POLICY, "secreta-123")).toBe(
      "La contraseña debe incluir una mayúscula."
    )
    expect(passwordPolicyError(POLICY, "Secreta-abc")).toBe(
      "La contraseña debe incluir un número."
    )
    expect(passwordPolicyError(POLICY, "Secreta1234")).toBe(
      "La contraseña debe incluir un símbolo."
    )
  })

  it("skips the rules the policy turns off", () => {
    const lenient: SecuritySettings = {
      ...POLICY,
      passwordMinLength: 6,
      passwordRequireUppercase: false,
      passwordRequireNumber: false,
      passwordRequireSymbol: false,
    }
    expect(passwordPolicyError(lenient, "simple")).toBeNull()
  })
})

describe("generateTempPassword", () => {
  it("satisfies the strictest policy", () => {
    const password = generateTempPassword(POLICY)
    expect(passwordPolicyError(POLICY, password)).toBeNull()
    expect(password).toHaveLength(12)
  })

  it("grows to a minimum length above 12", () => {
    const policy = { ...POLICY, passwordMinLength: 40 }
    const password = generateTempPassword(policy)
    expect(password).toHaveLength(40)
    expect(passwordPolicyError(policy, password)).toBeNull()
  })

  it("is different every time", () => {
    expect(generateTempPassword(POLICY)).not.toBe(generateTempPassword(POLICY))
  })
})

describe("withNotificationDefaults", () => {
  it("adds toggles a club saved before they existed, keeping its choices", () => {
    const { conversations: _, ...older } =
      DEFAULT_APP_SETTINGS.notifications.inApp
    const saved = {
      ...DEFAULT_APP_SETTINGS.notifications,
      inApp: { ...older, lowStock: false },
    }
    expect(withNotificationDefaults(saved).inApp).toEqual({
      ...DEFAULT_APP_SETTINGS.notifications.inApp,
      lowStock: false,
      conversations: true,
    })
  })

  it("keeps a saved choice for the new toggle", () => {
    const saved = {
      ...DEFAULT_APP_SETTINGS.notifications,
      inApp: {
        ...DEFAULT_APP_SETTINGS.notifications.inApp,
        conversations: false,
      },
    }
    expect(withNotificationDefaults(saved)).toEqual(saved)
  })
})
