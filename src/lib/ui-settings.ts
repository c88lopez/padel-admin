/**
 * UI preferences: theme and base font size belong to the user (`user.theme`,
 * `user.font_size`), the accent color to the club (`club.accent`, its
 * branding). The server loads them with the session and club context; this
 * module only knows their shape and how to apply them to <html>.
 *
 * Preferences are applied by mutating CSS custom properties / the `.dark` class
 * on <html>. Inline styles on the root element win over the stylesheet's
 * `:root`/`.dark` definitions, so the accent applies in both light and dark
 * mode.
 */

export const THEME_MODES = ["light", "dark", "system"] as const
export type ThemeMode = (typeof THEME_MODES)[number]
export const FONT_SIZE_KEYS = ["sm", "md", "lg", "xl"] as const
export type FontSizeKey = (typeof FONT_SIZE_KEYS)[number]

export interface AccentColor {
  key: string
  label: string
  /** Swatch color shown in the picker (any CSS color). */
  swatch: string
  /**
   * OKLCH hue applied to --brand-hue. styles.css tints the large surfaces
   * (sidebar, borders, muted backgrounds) with it, with separate lightness for
   * light and dark mode, so the club's color shows beyond buttons and charts.
   */
  hue: number
  /** OKLCH value applied to --primary. */
  primary: string
  /** OKLCH value applied to --primary-foreground. */
  primaryForeground: string
  /** 5-shade ramp (light → dark) applied to --chart-1..5. */
  chart: [string, string, string, string, string]
}

// A chart ramp keeps the lightness/chroma progression of the default green
// palette and only swaps the hue, so every accent gets a coherent 5-shade set.
function chartRamp(hue: number): [string, string, string, string, string] {
  return [
    `oklch(0.871 0.15 ${hue})`,
    `oklch(0.723 0.219 ${hue})`,
    `oklch(0.627 0.194 ${hue})`,
    `oklch(0.527 0.154 ${hue})`,
    `oklch(0.448 0.119 ${hue})`,
  ]
}

export const ACCENT_COLORS: AccentColor[] = [
  {
    key: "green",
    label: "Green",
    hue: 150.069,
    swatch: "oklch(0.527 0.154 150.069)",
    primary: "oklch(0.527 0.154 150.069)",
    primaryForeground: "oklch(0.982 0.018 155.826)",
    chart: [
      "oklch(0.871 0.15 154.449)",
      "oklch(0.723 0.219 149.579)",
      "oklch(0.627 0.194 149.214)",
      "oklch(0.527 0.154 150.069)",
      "oklch(0.448 0.119 151.328)",
    ],
  },
  {
    key: "blue",
    label: "Blue",
    hue: 262.9,
    swatch: "oklch(0.546 0.183 262.9)",
    primary: "oklch(0.546 0.183 262.9)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(262.9),
  },
  {
    key: "violet",
    label: "Violet",
    hue: 293.9,
    swatch: "oklch(0.541 0.222 293.9)",
    primary: "oklch(0.541 0.222 293.9)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(293.9),
  },
  {
    key: "orange",
    label: "Orange",
    hue: 50.5,
    swatch: "oklch(0.646 0.182 50.5)",
    primary: "oklch(0.646 0.182 50.5)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(50.5),
  },
  {
    key: "rose",
    label: "Rose",
    hue: 17.6,
    swatch: "oklch(0.586 0.222 17.6)",
    primary: "oklch(0.586 0.222 17.6)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(17.6),
  },
  {
    key: "red",
    label: "Red",
    hue: 27.3,
    swatch: "oklch(0.577 0.245 27.3)",
    primary: "oklch(0.577 0.245 27.3)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(27.3),
  },
  {
    key: "amber",
    label: "Amber",
    hue: 70.1,
    swatch: "oklch(0.769 0.16 70.1)",
    primary: "oklch(0.769 0.16 70.1)",
    primaryForeground: "oklch(0.27 0.03 70.1)",
    chart: chartRamp(70.1),
  },
  {
    key: "teal",
    label: "Teal",
    hue: 185.5,
    swatch: "oklch(0.6 0.116 185.5)",
    primary: "oklch(0.6 0.116 185.5)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(185.5),
  },
  {
    key: "cyan",
    label: "Cyan",
    hue: 220.5,
    swatch: "oklch(0.62 0.13 220.5)",
    primary: "oklch(0.62 0.13 220.5)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(220.5),
  },
  {
    key: "indigo",
    label: "Indigo",
    hue: 277.3,
    swatch: "oklch(0.512 0.207 277.3)",
    primary: "oklch(0.512 0.207 277.3)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(277.3),
  },
  {
    key: "fuchsia",
    label: "Fuchsia",
    hue: 322.4,
    swatch: "oklch(0.591 0.254 322.4)",
    primary: "oklch(0.591 0.254 322.4)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(322.4),
  },
  {
    key: "pink",
    label: "Pink",
    hue: 354.3,
    swatch: "oklch(0.62 0.2 354.3)",
    primary: "oklch(0.62 0.2 354.3)",
    primaryForeground: "oklch(0.985 0 0)",
    chart: chartRamp(354.3),
  },
]

export const FONT_SIZES: { key: FontSizeKey; label: string; px: number }[] = [
  { key: "sm", label: "Small", px: 14 },
  { key: "md", label: "Default", px: 16 },
  { key: "lg", label: "Large", px: 18 },
  { key: "xl", label: "Extra Large", px: 20 },
]

export interface UiSettings {
  theme: ThemeMode
  accent: string
  fontSize: FontSizeKey
}

export const DEFAULT_UI_SETTINGS: UiSettings = {
  theme: "light",
  accent: "green",
  fontSize: "md",
}

/** The user's own preferences, as stored on their `user` row. */
export interface UserUiPreferences {
  theme: ThemeMode
  fontSize: FontSizeKey
}

function isThemeMode(value: unknown): value is ThemeMode {
  return THEME_MODES.includes(value as ThemeMode)
}

function isFontSizeKey(value: unknown): value is FontSizeKey {
  return FONT_SIZE_KEYS.includes(value as FontSizeKey)
}

/**
 * The UI settings for a user in a club. Unknown stored values (or no user, as
 * on /login) fall back to the defaults.
 */
export function resolveUiSettings(
  user: { theme?: unknown; fontSize?: unknown } | null | undefined,
  clubAccent: string | null | undefined
): UiSettings {
  return {
    theme: isThemeMode(user?.theme) ? user.theme : DEFAULT_UI_SETTINGS.theme,
    fontSize: isFontSizeKey(user?.fontSize)
      ? user.fontSize
      : DEFAULT_UI_SETTINGS.fontSize,
    accent: accentColor(clubAccent).key,
  }
}

/** The accent with this key, or the default (green) for an unknown key. */
export function accentColor(key: string | null | undefined): AccentColor {
  return ACCENT_COLORS.find((a) => a.key === key) ?? ACCENT_COLORS[0]
}

function resolveDark(theme: ThemeMode): boolean {
  if (theme === "dark") return true
  if (theme === "light") return false
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

// The CSS custom properties an accent sets on <html>. `--accent` (item
// hover/focus highlight) defaults to the brand color in this theme, so it
// follows the accent too; otherwise menus and the command palette would keep
// the default color instead of the club's.
function accentCssVars(accent: AccentColor): [string, string][] {
  return [
    ["--primary", accent.primary],
    ["--primary-foreground", accent.primaryForeground],
    ["--sidebar-primary", accent.primary],
    ["--sidebar-primary-foreground", accent.primaryForeground],
    ["--accent", accent.primary],
    ["--accent-foreground", accent.primaryForeground],
    ["--ring", accent.primary],
    ["--brand-hue", String(accent.hue)],
    ...accent.chart.map((shade, i): [string, string] => [
      `--chart-${i + 1}`,
      shade,
    ]),
  ]
}

/**
 * Returns a self-contained script (no imports) that applies `settings` to
 * <html> synchronously, before first paint. The server renders it in the
 * document <head> with the user's and club's saved values, so a full page load
 * starts at the right theme/accent/size instead of flashing the defaults. It
 * has to be a script rather than server-rendered attributes because the
 * "system" theme depends on the browser. Mirrors `applyUiSettings`.
 */
export function getUiSettingsInitScript(settings: UiSettings): string {
  const accent = accentColor(settings.accent)
  const font =
    FONT_SIZES.find((f) => f.key === settings.fontSize) ?? FONT_SIZES[1]
  const vars = accentCssVars(accent)
  // JSON-encoded values can't close the <script> tag: none of them contain "<".
  return `(function(){try{
var t=${JSON.stringify(settings.theme)},V=${JSON.stringify(vars)};
var r=document.documentElement;
r.classList.toggle("dark",t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches));
for(var i=0;i<V.length;i++){r.style.setProperty(V[i][0],V[i][1]);}
r.style.fontSize=${JSON.stringify(`${font.px}px`)};
}catch(e){}})();`
}

export function applyUiSettings(settings: UiSettings) {
  if (typeof window === "undefined") return
  const root = document.documentElement
  root.classList.toggle("dark", resolveDark(settings.theme))
  for (const [name, value] of accentCssVars(accentColor(settings.accent))) {
    root.style.setProperty(name, value)
  }
  const fontSize =
    FONT_SIZES.find((f) => f.key === settings.fontSize) ?? FONT_SIZES[1]
  root.style.fontSize = `${fontSize.px}px`
}
