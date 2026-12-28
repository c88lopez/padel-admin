import { useEffect, useMemo, useState } from "react"
import {
  IconSettings,
  IconDotsVertical,
  IconSelector,
  IconCheck,
} from "@tabler/icons-react"
import { Link, useLocation, useRouter, useSearch } from "@tanstack/react-router"
import { toast } from "sonner"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { authClient } from "@/lib/auth-client"
import { setActiveClub } from "@/lib/clubs.functions"
import type { ClubContext } from "@/lib/clubs.functions"
import { clubAvatarStyle, initialsFromName } from "@/lib/club-avatar"
import { activeSidebarItem, sidebarGroups } from "@/lib/navigation"
import { activityDisplayName } from "@/lib/activities/templates"
import type { NavAccess, SidebarNavItem } from "@/lib/navigation"
import { errorMessage } from "@/lib/errors"
import { ClubSwitchOverlay } from "@/components/club-switch-overlay"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"

const settingsItem = {
  title: "Configuración",
  url: "/settings",
  icon: IconSettings,
}

function NavGroup({
  label,
  items,
  activeItem,
  badges,
  onNavigate,
}: {
  label?: string
  items: SidebarNavItem[]
  activeItem: SidebarNavItem | undefined
  badges: Readonly<Record<string, number>>
  onNavigate: () => void
}) {
  return (
    <SidebarGroup>
      {label && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={`${item.to}:${item.search?.activity ?? ""}`}>
              <SidebarMenuButton asChild isActive={item === activeItem}>
                <Link to={item.to} search={item.search} onClick={onNavigate}>
                  <item.icon />
                  <span>{item.label}</span>
                </Link>
              </SidebarMenuButton>
              {(badges[item.to] ?? 0) > 0 && (
                <SidebarMenuBadge>{badges[item.to]}</SidebarMenuBadge>
              )}
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

// The active club's avatar uses `bg-primary`, which is already its accent.
function ClubBrand({ initials, name }: { initials: string; name: string }) {
  return (
    <>
      <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
        {initials}
      </div>
      <span className="truncate font-semibold">{name}</span>
    </>
  )
}

function ClubSwitcher({
  context,
  activeName,
  activeInitials,
}: {
  context: ClubContext
  activeName: string
  activeInitials: string
}) {
  const router = useRouter()
  const [switchingTo, setSwitchingTo] = useState<{
    id: string
    name: string
    accent: string | null
  } | null>(null)

  // router.invalidate() resolves while the stale data is still on screen (the
  // loaders refetch in the background), so the overlay stays up until the
  // rendered context is the new club's. The timeout only guards against it
  // never arriving.
  useEffect(() => {
    if (!switchingTo) return
    if (switchingTo.id === context.activeClubId) {
      setSwitchingTo(null)
      return
    }
    const timeout = setTimeout(() => setSwitchingTo(null), 15_000)
    return () => clearTimeout(timeout)
  }, [switchingTo, context.activeClubId])

  async function switchClub(club: ClubContext["clubs"][number]) {
    if (club.id === context.activeClubId) return
    setSwitchingTo({ id: club.id, name: club.name, accent: club.accent })
    try {
      await setActiveClub({ data: { clubId: club.id } })
      await router.invalidate()
    } catch (error) {
      setSwitchingTo(null)
      toast.error("No se pudo cambiar de club", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  // With only one accessible club there's nothing to switch to — show the club
  // as static branding (visually enabled, no greyed-out look).
  if (context.clubs.length <= 1) {
    return (
      <div className="flex h-11 items-center gap-2 rounded-md px-2 text-sm">
        <ClubBrand initials={activeInitials} name={activeName} />
      </div>
    )
  }

  return (
    <DropdownMenu>
      <ClubSwitchOverlay target={switchingTo} />
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          className="h-11 data-[state=open]:bg-sidebar-accent"
          disabled={switchingTo !== null}
        >
          <ClubBrand initials={activeInitials} name={activeName} />
          <IconSelector className="ml-auto size-4 shrink-0 opacity-50" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="start" className="w-60">
        {context.clubs.map((club) => (
          <DropdownMenuItem
            key={club.id}
            onSelect={() => void switchClub(club)}
            className="gap-2"
          >
            <div
              className="flex size-6 shrink-0 items-center justify-center rounded-sm text-[10px] font-bold"
              style={clubAvatarStyle(club.accent)}
            >
              {initialsFromName(club.name)}
            </div>
            <span className="truncate">{club.name}</span>
            {context.activeClubId === club.id && (
              <IconCheck className="ml-auto size-4 shrink-0" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export type SidebarUser = {
  name?: string | null
  email?: string | null
  image?: string | null
}

export function AppSidebar({
  clubContext,
  user,
  access,
  attentionCount,
}: {
  clubContext: ClubContext
  user: SidebarUser
  // Which permission- and module-gated entries to show.
  access: NavAccess
  // Inbox conversations needing staff, counted on the Conversaciones entry.
  attentionCount: number
}) {
  const router = useRouter()
  const groups = useMemo(
    () =>
      sidebarGroups(
        clubContext.activities,
        (a) => activityDisplayName(a),
        access
      ),
    [clubContext.activities, access]
  )
  const pathname = useLocation({ select: (l) => l.pathname })
  const activity = useSearch({
    strict: false,
    select: (s: { activity?: unknown }) => s.activity,
  })
  const activeItem = activeSidebarItem(groups, pathname, activity)
  const badges = useMemo(
    () => ({ "/communications/conversations": attentionCount }),
    [attentionCount]
  )

  // On a narrow screen the menu covers the page, so a tap that picks a section
  // also closes it.
  const { isMobile, setOpenMobile } = useSidebar()
  function closeMobileMenu() {
    if (isMobile) setOpenMobile(false)
  }

  async function handleSignOut() {
    await authClient.signOut()
    router.navigate({ to: "/login" })
  }

  // The club name comes from the database (single source of truth).
  const activeName = clubContext.activeClubName ?? "Sin club"
  const activeInitials = clubContext.activeClubName
    ? initialsFromName(clubContext.activeClubName)
    : "?"

  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <ClubSwitcher
              context={clubContext}
              activeName={activeName}
              activeInitials={activeInitials}
            />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {groups.map(({ key, label, items }) => (
          <NavGroup
            key={key}
            label={label}
            items={items}
            activeItem={activeItem}
            badges={badges}
            onNavigate={closeMobileMenu}
          />
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={pathname.startsWith(settingsItem.url)}
                >
                  <Link to={settingsItem.url} onClick={closeMobileMenu}>
                    <settingsItem.icon />
                    <span>{settingsItem.title}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton className="h-12 data-[state=open]:bg-sidebar-accent">
                  <Avatar className="size-7 rounded-md">
                    <AvatarImage src={user.image ?? ""} alt={user.name ?? ""} />
                    <AvatarFallback className="rounded-md text-xs">
                      {initialsFromName(user.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col text-left leading-tight">
                    <span className="truncate text-sm font-medium">
                      {user.name ?? "Cuenta"}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {user.email ?? ""}
                    </span>
                  </div>
                  <IconDotsVertical className="ml-auto size-4 shrink-0" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" className="w-56">
                <DropdownMenuItem>Perfil</DropdownMenuItem>
                <DropdownMenuItem onSelect={handleSignOut}>
                  Cerrar sesión
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
