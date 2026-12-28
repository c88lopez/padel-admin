// Single source of truth for app navigation. The sidebar primary nav and the
// command palette both derive their entries from this list so a new page only
// needs to be added once (no drift between the two surfaces).

import {
  IconBell,
  IconBuilding,
  IconBox,
  IconBuildingStore,
  IconCalendar,
  IconCalendarCog,
  IconChartBar,
  IconDashboard,
  IconLayoutGrid,
  IconMapPin,
  IconMessages,
  IconPalette,
  IconReceipt,
  IconSchool,
  IconSend,
  IconSettings,
  IconTemplate,
  IconTrophy,
  IconUsers,
  IconUsersGroup,
  IconUserStar,
} from "@tabler/icons-react"
import type { Icon } from "@tabler/icons-react"
import {
  activityProvides,
  enabledBlocks,
  getTemplate,
} from "@/lib/activities/templates"
import type { ActivitySummary, BlockKey } from "@/lib/activities/templates"
import { can } from "@/lib/permissions"
import type { Permission } from "@/lib/permissions"

// Sidebar group keys. "activity" entries are repeated in one group per active
// activity that provides their block, labelled with the activity's name.
// "customers" entries are repeated in the Customers group once per active
// activity, labelled with what it calls its customers (Jugadores, Alumnos…).
// "communications" is the organization's, whichever club is active.
export type SidebarGroup =
  | "general"
  | "activity"
  | "inventory"
  | "customers"
  | "communications"

// Modules an organization turns on; their entries show only then.
export type NavFeature = "communications"

// Who's looking: entries with a permission or a feature need them.
export interface NavAccess {
  role: string | null | undefined
  features: ReadonlySet<NavFeature>
}

export function navAccess(
  role: string | null | undefined,
  communicationsEnabled: boolean
): NavAccess {
  return {
    role,
    features: new Set<NavFeature>(
      communicationsEnabled ? ["communications"] : []
    ),
  }
}

export interface NavEntry {
  to: string
  icon: Icon
  // Sidebar primary nav. Omit to exclude the entry from the sidebar (e.g. the
  // settings sub-pages, which only live in the command palette).
  sidebarGroup?: SidebarGroup
  sidebarLabel?: string
  // Command palette. Omit to exclude the entry from the palette.
  commandGroup?: string
  commandLabel?: string
  // Extra search terms for the command palette (English synonyms welcome).
  keywords?: string
  // Only shown when one of the club's active activities provides this
  // building block (e.g. tournaments need "competitions").
  block?: BlockKey
  // The page filters by the `activity` search param, so activity groups link
  // to it already filtered.
  activityFilter?: boolean
  // Only shown to roles with this permission.
  permission?: Permission
  // Only shown when the organization has this module on.
  feature?: NavFeature
}

// What every page of the organization's communications shares.
const COMMUNICATIONS = {
  permission: "communications:manage",
  feature: "communications",
  sidebarGroup: "communications",
  commandGroup: "Comunicaciones",
} as const satisfies Partial<NavEntry>

export const NAV_ENTRIES: NavEntry[] = [
  {
    to: "/",
    icon: IconDashboard,
    sidebarGroup: "general",
    sidebarLabel: "Panel",
    commandGroup: "Pistas",
    commandLabel: "Panel",
  },
  {
    to: "/reservations",
    icon: IconCalendar,
    block: "bookings",
    sidebarGroup: "activity",
    sidebarLabel: "Reservas",
    commandGroup: "Pistas",
    commandLabel: "Reservas",
  },
  {
    to: "/inventory/dashboard",
    icon: IconChartBar,
    sidebarGroup: "inventory",
    sidebarLabel: "Panel",
    commandGroup: "Inventario",
    commandLabel: "Panel de ventas",
  },
  {
    to: "/inventory",
    icon: IconBox,
    sidebarGroup: "inventory",
    sidebarLabel: "Stock",
    commandGroup: "Inventario",
    commandLabel: "Stock",
  },
  {
    to: "/inventory/sales-log",
    icon: IconReceipt,
    sidebarGroup: "inventory",
    sidebarLabel: "Registro de ventas",
    commandGroup: "Inventario",
    commandLabel: "Registro de ventas",
  },
  {
    to: "/coaches",
    icon: IconUserStar,
    block: "sessions",
    activityFilter: true,
    sidebarGroup: "activity",
    sidebarLabel: "Entrenadores",
    commandGroup: "Entrenadores",
    commandLabel: "Entrenadores",
  },
  {
    to: "/coaches/classes",
    icon: IconSchool,
    block: "sessions",
    activityFilter: true,
    sidebarGroup: "activity",
    sidebarLabel: "Clases",
    commandGroup: "Entrenadores",
    commandLabel: "Clases",
  },
  {
    to: "/customers",
    icon: IconUsers,
    activityFilter: true,
    sidebarGroup: "customers",
    sidebarLabel: "Jugadores",
    commandGroup: "Jugadores",
    commandLabel: "Jugadores",
  },
  {
    to: "/tournaments",
    icon: IconTrophy,
    block: "competitions",
    sidebarGroup: "activity",
    sidebarLabel: "Torneos",
    commandGroup: "Torneos",
    commandLabel: "Torneos",
  },
  {
    ...COMMUNICATIONS,
    to: "/communications/conversations",
    icon: IconMessages,
    sidebarLabel: "Conversaciones",
    commandLabel: "Conversaciones",
    keywords: "whatsapp telegram mensajes inbox messages chat",
  },
  {
    ...COMMUNICATIONS,
    to: "/communications/campaigns",
    icon: IconSend,
    sidebarLabel: "Envíos",
    commandLabel: "Envíos",
    keywords: "whatsapp telegram promociones mensajes broadcasts campaigns",
  },
  {
    ...COMMUNICATIONS,
    to: "/communications/templates",
    icon: IconTemplate,
    sidebarLabel: "Plantillas",
    commandLabel: "Plantillas",
    keywords: "whatsapp mensajes templates",
  },
  {
    ...COMMUNICATIONS,
    to: "/communications/groups",
    icon: IconUsersGroup,
    sidebarLabel: "Grupos",
    commandLabel: "Grupos",
    keywords: "clientes groups",
  },
  {
    ...COMMUNICATIONS,
    to: "/communications/settings",
    icon: IconSettings,
    sidebarLabel: "Ajustes",
    commandLabel: "Ajustes de comunicaciones",
    keywords:
      "whatsapp asistente recordatorios preguntas frecuentes assistant reminders faq settings",
  },
  // Settings sub-pages: command palette only (the sidebar exposes a single
  // "Settings" entry in its footer).
  {
    to: "/settings/general",
    icon: IconBuildingStore,
    commandGroup: "Configuración del club",
    commandLabel: "General",
    keywords:
      "club currency locale profile general configuración color accent acento",
  },
  {
    to: "/settings/activities",
    icon: IconLayoutGrid,
    commandGroup: "Configuración del club",
    commandLabel: "Actividades",
    keywords: "activities modules sports padel pilates actividades deportes",
  },
  {
    to: "/settings/spaces",
    icon: IconMapPin,
    commandGroup: "Configuración del club",
    commandLabel: "Espacios",
    keywords: "spaces courts studios rooms espacios pistas salas",
  },
  {
    to: "/settings/reservations",
    icon: IconCalendarCog,
    commandGroup: "Configuración del club",
    commandLabel: "Configuración de reservas",
    keywords: "hours booking rules horario reservas",
  },
  {
    to: "/settings/notifications",
    icon: IconBell,
    commandGroup: "Configuración del club",
    commandLabel: "Configuración de notificaciones",
    keywords: "email whatsapp reminders notificaciones",
  },
  {
    to: "/settings/users",
    icon: IconUsers,
    commandGroup: "Organización",
    commandLabel: "Usuarios",
    keywords: "roles security password usuarios",
  },
  {
    to: "/settings/organization",
    icon: IconBuilding,
    commandGroup: "Organización",
    commandLabel: "General de la organización",
    keywords: "organization company name organización empresa nombre",
  },
  {
    to: "/settings/catalog",
    icon: IconBox,
    commandGroup: "Organización",
    commandLabel: "Catálogo de productos",
    keywords: "catalog products items catálogo productos artículos",
  },
  {
    to: "/settings/ui",
    icon: IconPalette,
    commandGroup: "Preferencias",
    commandLabel: "Apariencia",
    keywords: "theme font size ui apariencia tema",
  },
]

export interface SidebarNavItem {
  to: string
  icon: Icon
  label: string
  search?: { activity: string }
}

export interface SidebarNavGroup {
  key: string
  // Absent for the unlabelled top group.
  label?: string
  items: SidebarNavItem[]
}

function isVisible(
  entry: NavEntry,
  blocks: ReadonlySet<BlockKey>,
  access?: NavAccess
): boolean {
  return (
    (entry.block === undefined || blocks.has(entry.block)) &&
    (entry.permission === undefined || can(access?.role, entry.permission)) &&
    (entry.feature === undefined || !!access?.features.has(entry.feature))
  )
}

function toSidebarItem(entry: NavEntry, activityId?: string): SidebarNavItem {
  return {
    to: entry.to,
    icon: entry.icon,
    label: entry.sidebarLabel as string,
    ...(activityId && entry.activityFilter
      ? { search: { activity: activityId } }
      : {}),
  }
}

// Entries for a shared sidebar group, in declaration order.
export function sidebarItemsForGroup(
  group: "general" | "inventory" | "communications",
  blocks: ReadonlySet<BlockKey>,
  access?: NavAccess
): SidebarNavItem[] {
  return NAV_ENTRIES.filter(
    (e) =>
      e.sidebarGroup === group && e.sidebarLabel && isVisible(e, blocks, access)
  ).map((e) => toSidebarItem(e))
}

// Entries for one activity's group: those whose block the activity provides.
export function sidebarItemsForActivity(
  activity: ActivitySummary
): SidebarNavItem[] {
  return NAV_ENTRIES.filter(
    (e) =>
      e.sidebarGroup === "activity" &&
      e.sidebarLabel &&
      e.block !== undefined &&
      activityProvides(activity, e.block)
  ).map((e) => toSidebarItem(e, activity.id))
}

// The Customers group: each customer entry once per active activity, named
// with the activity's word for its customers.
export function sidebarCustomerItems(
  activities: readonly ActivitySummary[]
): SidebarNavItem[] {
  const entries = NAV_ENTRIES.filter((e) => e.sidebarGroup === "customers")
  return activities.flatMap((a) => {
    const template = getTemplate(a.templateKey)
    if (!a.active || !template) return []
    return entries.map((e) => ({
      ...toSidebarItem(e, a.id),
      label: template.customers.title,
    }))
  })
}

/**
 * The sidebar, in display order: the dashboard, the organization's
 * communications (high up, so its count of conversations to attend shows
 * without scrolling), one group per active activity (named after it), then
 * the club-wide sections. Empty groups are dropped.
 */
export function sidebarGroups(
  activities: readonly ActivitySummary[],
  activityName: (activity: ActivitySummary) => string,
  access?: NavAccess
): SidebarNavGroup[] {
  const blocks = enabledBlocks(activities)
  const groups: SidebarNavGroup[] = [
    { key: "general", items: sidebarItemsForGroup("general", blocks, access) },
    {
      key: "communications",
      label: "Comunicaciones",
      items: sidebarItemsForGroup("communications", blocks, access),
    },
    ...activities
      .filter((a) => a.active)
      .map((a) => ({
        key: `activity:${a.id}`,
        label: activityName(a),
        items: sidebarItemsForActivity(a),
      })),
    {
      key: "inventory",
      label: "Inventario",
      items: sidebarItemsForGroup("inventory", blocks, access),
    },
    {
      key: "customers",
      label: "Clientes",
      items: sidebarCustomerItems(activities),
    },
  ]
  return groups.filter((g) => g.items.length > 0)
}

/**
 * The sidebar item for the current page, or undefined when no item links to
 * it. Paths match exactly, since some items' paths are prefixes of others
 * (Stock is /inventory). An item repeated per activity matches on the URL's
 * `activity`; without one, the first matches, as the pages default to the
 * first active activity and the groups are in that order.
 */
export function activeSidebarItem(
  groups: readonly SidebarNavGroup[],
  pathname: string,
  activity: unknown
): SidebarNavItem | undefined {
  const candidates = groups
    .flatMap((g) => g.items)
    .filter((item) => item.to === pathname)
  return (
    candidates.find((item) => item.search?.activity === activity) ??
    candidates.at(0)
  )
}

export interface CommandNavItem {
  to: string
  icon: Icon
  label: string
  group: string
  keywords?: string
}

// Command-palette entries, in declaration order, limited to the building
// blocks the club's activities provide.
export function commandItems(
  blocks: ReadonlySet<BlockKey>,
  access?: NavAccess
): CommandNavItem[] {
  return NAV_ENTRIES.filter(
    (e) => e.commandLabel && e.commandGroup && isVisible(e, blocks, access)
  ).map((e) => ({
    to: e.to,
    icon: e.icon,
    label: e.commandLabel as string,
    group: e.commandGroup as string,
    keywords: e.keywords,
  }))
}
