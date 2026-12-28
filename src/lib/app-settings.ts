/**
 * Per-club application settings (club profile, notifications, security,
 * sales): the
 * shape, defaults and pure helpers. The values live in the `club_settings`
 * table (see app-settings.server.ts); the authenticated layout loads the
 * active club's settings and components read them with `useAppSettings()`.
 * Imported by client and server, so it must stay free of the DB driver.
 */

import { useLoaderData } from "@tanstack/react-router"
import { USER_ROLES } from "@/lib/users"
import type { StaffRole, UserRole } from "@/lib/users"

// --- Types ---

export type TimeFormat = "12h" | "24h"
export type WeekStart = "monday" | "sunday"

export interface GeneralSettings {
  address: string
  phone: string
  email: string
  timeFormat: TimeFormat
  weekStart: WeekStart
}

export interface NotificationSettings {
  // Customer messages on WhatsApp and Telegram, reminders included, are set
  // in Comunicaciones → Ajustes (organization_communications).
  channels: { email: boolean }
  events: { confirmations: boolean; cancellations: boolean }
  inApp: {
    bookings: boolean
    payments: boolean
    lowStock: boolean
    // Inbox conversations that need staff (an assistant hand-off, a flag).
    conversations: boolean
    system: boolean
  }
}

export interface SecuritySettings {
  // Players are made from a customer, so they're never the default.
  defaultRole: StaffRole
  passwordMinLength: number
  passwordRequireUppercase: boolean
  passwordRequireNumber: boolean
  passwordRequireSymbol: boolean
  passwordExpiryDays: number
  sessionTimeoutMinutes: number
}

export interface SalesSettings {
  // How long after a sale is recorded it can still be edited; 0 = never.
  editWindowHours: number
}

export interface AppSettings {
  general: GeneralSettings
  notifications: NotificationSettings
  security: SecuritySettings
  sales: SalesSettings
}

// --- Option lists (for selects) ---

export const TIMEZONES: string[] = [
  "UTC",
  "Europe/Madrid",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "America/Argentina/Buenos_Aires",
  "America/Sao_Paulo",
]

export const SALE_EDIT_WINDOWS: { hours: number; label: string }[] = [
  { hours: 0, label: "No se pueden editar" },
  { hours: 1, label: "1 hora" },
  { hours: 6, label: "6 horas" },
  { hours: 12, label: "12 horas" },
  { hours: 24, label: "1 día" },
  { hours: 48, label: "2 días" },
  { hours: 72, label: "3 días" },
  { hours: 168, label: "7 días" },
]

// --- Defaults ---

export const DEFAULT_APP_SETTINGS: AppSettings = {
  general: {
    address: "",
    phone: "",
    email: "",
    timeFormat: "24h",
    weekStart: "monday",
  },
  notifications: {
    channels: { email: true },
    events: { confirmations: true, cancellations: true },
    inApp: {
      bookings: true,
      payments: true,
      lowStock: true,
      conversations: true,
      system: true,
    },
  },
  security: {
    defaultRole: "Front Desk",
    passwordMinLength: 8,
    passwordRequireUppercase: true,
    passwordRequireNumber: true,
    passwordRequireSymbol: false,
    passwordExpiryDays: 90,
    sessionTimeoutMinutes: 30,
  },
  sales: { editWindowHours: 24 },
}

/**
 * A club's saved notifications, with the defaults for the toggles added
 * after it last saved (the column is JSON, so old rows lack them).
 */
export function withNotificationDefaults(saved: {
  [K in keyof NotificationSettings]?: Partial<NotificationSettings[K]>
}): NotificationSettings {
  const defaults = DEFAULT_APP_SETTINGS.notifications
  return {
    channels: { ...defaults.channels, ...saved.channels },
    events: { ...defaults.events, ...saved.events },
    inApp: { ...defaults.inApp, ...saved.inApp },
  }
}

/** The active club's settings, loaded by the authenticated layout. */
export function useAppSettings(): AppSettings {
  return useLoaderData({
    from: "/_authenticated",
    select: (d) => d.appSettings,
  })
}

// --- Password policy ---

/**
 * Why a password breaks the club's policy (a Spanish message), or null when it
 * complies. Shared by the new-user form and the server, which enforces it.
 */
export function passwordPolicyError(
  security: SecuritySettings,
  password: string
): string | null {
  if (password.length < security.passwordMinLength)
    return `La contraseña debe tener al menos ${security.passwordMinLength} caracteres.`
  if (security.passwordRequireUppercase && !/[A-Z]/.test(password))
    return "La contraseña debe incluir una mayúscula."
  if (security.passwordRequireNumber && !/[0-9]/.test(password))
    return "La contraseña debe incluir un número."
  if (security.passwordRequireSymbol && !/[^A-Za-z0-9]/.test(password))
    return "La contraseña debe incluir un símbolo."
  return null
}

/**
 * A random temporary password that satisfies any policy the settings allow:
 * an uppercase letter, a lowercase letter, a digit and a symbol, padded with
 * random hex up to the policy's minimum length (at least 12 characters).
 */
export function generateTempPassword(security: SecuritySettings): string {
  const length = Math.max(12, security.passwordMinLength)
  let random = ""
  while (random.length < length - 4) {
    random += crypto.randomUUID().replace(/-/g, "")
  }
  return `Aa1!${random.slice(0, length - 4)}`
}

// --- Helpers ---

/** The single currency symbol used across the app for now. */
export const CURRENCY_SYMBOL = "$"

// Spanish (Argentina) number format: "$1.234,50". The symbol is fixed to "$"
// for now; clubs will get per-country currency support later.
export function formatCurrency(amount: number, fractionDigits = 2): string {
  return `${CURRENCY_SYMBOL}${amount.toLocaleString("es-AR", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })}`
}

/** Returns the currency symbol, for compact contexts like chart axes. */
export function getCurrencySymbol(): string {
  return CURRENCY_SYMBOL
}

/** Formats a single "HH:MM" string respecting the 12h/24h preference. */
export function formatTimeString(hhmm: string, timeFormat: TimeFormat): string {
  const [h, m] = hhmm.split(":").map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm
  if (timeFormat === "24h") {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
  }
  const period = h >= 12 ? "PM" : "AM"
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, "0")} ${period}`
}

/** Formats a "HH:MM – HH:MM" range respecting the 12h/24h preference. */
export function formatTimeRange(range: string, timeFormat: TimeFormat): string {
  const [start, end] = range.split(" – ")
  if (!start || !end) return range
  return `${formatTimeString(start, timeFormat)} – ${formatTimeString(end, timeFormat)}`
}

/** Parses an input value into a number, clamped to [min, max]. */
export function clampNumber(
  value: string,
  min: number,
  max = Number.POSITIVE_INFINITY
): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

/** Formats an "HH:MM" string respecting the configured 12h/24h preference. */
export function formatHour(hour: number, timeFormat: TimeFormat): string {
  if (timeFormat === "24h") return `${String(hour).padStart(2, "0")}:00`
  const period = hour >= 12 ? "PM" : "AM"
  const h12 = hour % 12 === 0 ? 12 : hour % 12
  return `${h12} ${period}`
}

export { USER_ROLES }
export type { UserRole }
