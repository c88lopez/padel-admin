import { useMemo, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import type { ColumnDef } from "@tanstack/react-table"
import { IconPlus } from "@tabler/icons-react"
import { format, parseISO } from "date-fns"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { DataTable } from "@/components/data-table"
import { PageHeader } from "@/components/page-header"
import { NewReservationDrawer } from "@/components/new-reservation-drawer"
import { SpaceTimeline } from "@/components/space-timeline"
import type { TimelineItem } from "@/components/space-timeline"
import { listActivities } from "@/lib/activities.functions"
import { spacesForBlock } from "@/lib/activities/templates"
import { spaceNoun } from "@/lib/activities/spaces"
import { RowActions } from "@/components/row-actions"
import {
  ConfirmationBadge,
  ConfirmationSection,
} from "@/components/reservation-confirmation"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { SeriesIcon } from "@/components/series-icon"
import { SeriesScopeDialog } from "@/components/series-scope-dialog"
import {
  deleteReservation,
  listReservations,
  requestReservationConfirmation,
} from "@/lib/reservations.functions"
import type { ReservationListItem } from "@/lib/reservations.functions"
import { listSpaces } from "@/lib/spaces.functions"
import type { SpaceRecord } from "@/lib/spaces.functions"
import { getReservationSettings } from "@/lib/reservation-settings.functions"
import { useCommunicationsEnabled } from "@/hooks/use-communications"
import { useCan } from "@/hooks/use-permissions"
import {
  CONFIRMATION_FILTERS,
  confirmationLabel,
  matchesConfirmation,
} from "@/lib/reservation-confirmation"
import type { ConfirmationFilter } from "@/lib/reservation-confirmation"
import { formatTimeRange, useAppSettings } from "@/lib/app-settings"
import { classStatus } from "@/lib/classes"
import { errorMessage } from "@/lib/errors"
import { describeRule } from "@/lib/recurrence"
import { groupBySeries } from "@/lib/series-groups"
import type { SeriesScope } from "@/lib/series"

export const Route = createFileRoute("/_authenticated/reservations")({
  loader: async () => {
    const activities = await listActivities()
    return {
      reservations: await listReservations(),
      // Only spaces whose activity takes bookings (courts, not studios).
      courts: spacesForBlock(await listSpaces(), activities, "bookings"),
      settings: await getReservationSettings(),
      activities,
    }
  },
  component: ReservationsPage,
})

// Table/timeline row: a reservation plus a derived "HH:MM – HH:MM" range;
// or a series shown once (its next booking's fields, or its last one's once
// it's over) with its bookings as nested rows.
type ReservationRow = ReservationListItem & {
  timeRange: string
  group?: { next: ReservationRow | null; remaining: number }
  subRows?: ReservationRow[]
}

function isOver(r: ReservationListItem): boolean {
  return classStatus(r.date, r.startTime, r.durationMinutes) === "Completed"
}

function toRows(reservations: ReservationRow[]): ReservationRow[] {
  return groupBySeries(reservations, isOver).map((group) =>
    group.kind === "single"
      ? group.item
      : {
          ...(group.next ?? group.last),
          id: `series:${group.seriesId}`,
          group: { next: group.next, remaining: group.remaining },
          subRows: group.items,
        }
  )
}

function endTime(startTime: string, durationMinutes: number): string {
  const [h, m] = startTime.split(":").map(Number)
  const total = h * 60 + m + durationMinutes
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(
    total % 60
  ).padStart(2, "0")}`
}

function buildRange(r: ReservationListItem): string {
  return `${r.startTime} – ${endTime(r.startTime, r.durationMinutes)}`
}

// --- Table columns ---

function TimeCell({ time }: { time: string }) {
  const { general } = useAppSettings()
  return <>{formatTimeRange(time, general.timeFormat)}</>
}

function toReservationData(r: ReservationRow) {
  return {
    id: r.id,
    customerName: r.customerName,
    spaceId: r.spaceId,
    date: parseISO(r.date),
    time: r.startTime,
    duration: String(r.durationMinutes),
    paymentStatus: r.paymentStatus,
    series: r.series,
  }
}

function ReservationActions({
  reservation,
  courts,
}: {
  reservation: ReservationRow
  courts: SpaceRecord[]
}) {
  const router = useRouter()
  const canManage = useCan("reservations:manage")
  const canOpenInbox = useCan("communications:manage")
  const communicationsEnabled = useCommunicationsEnabled()
  const { activities } = Route.useLoaderData()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteScopeOpen, setDeleteScopeOpen] = useState(false)

  async function handleDelete(scope: SeriesScope = "this") {
    try {
      await deleteReservation({ data: { id: reservation.id, scope } })
      // Reloaded first, so the toast shows with the list already updated.
      await router.invalidate()
      toast.success("Reserva eliminada", {
        description: `${reservation.customerName} · ${reservation.timeRange}`,
      })
    } catch (err) {
      toast.error("No se pudo eliminar la reserva", {
        // Why, when the server says (the cancellation cutoff, say).
        description: errorMessage(err, "Inténtalo de nuevo."),
      })
    }
  }

  async function askToConfirm() {
    try {
      await requestReservationConfirmation({
        data: { id: reservation.id, key: crypto.randomUUID() },
      })
      await router.invalidate()
      toast.success("Confirmación pedida", {
        description: `Le escribimos a ${reservation.customerName}.`,
      })
    } catch (err) {
      toast.error("No se pudo pedir la confirmación", {
        description: errorMessage(err, "Inténtalo de nuevo."),
      })
    }
  }

  if (!canManage) return null

  return (
    <>
      <NewReservationDrawer
        details={
          communicationsEnabled && (
            <ConfirmationSection
              reservation={reservation}
              showConversation={canOpenInbox}
            />
          )
        }
        reservation={toReservationData(reservation)}
        courts={courts}
        activities={activities}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <RowActions
        extraItems={
          communicationsEnabled &&
          reservation.hasCustomer &&
          !isOver(reservation)
            ? [
                {
                  label: reservation.confirmation.requestedAt
                    ? "Volver a pedir confirmación"
                    : "Pedir confirmación",
                  onClick: () => void askToConfirm(),
                },
              ]
            : []
        }
        onEdit={() => setEditOpen(true)}
        // A series' booking asks which bookings to delete instead.
        confirmDelete={!reservation.series}
        onDelete={() =>
          reservation.series ? setDeleteScopeOpen(true) : handleDelete()
        }
      />
      {reservation.series && (
        <SeriesScopeDialog
          kind="reservation"
          open={deleteScopeOpen}
          onOpenChange={setDeleteScopeOpen}
          title="Eliminar reserva recurrente"
          actionLabel="Eliminar"
          destructive
          onConfirm={(scope) => void handleDelete(scope)}
        />
      )}
    </>
  )
}

// A series row's menu: edits and deletes apply to the whole series, through
// its next booking.
function SeriesActions({
  next,
  courts,
}: {
  next: ReservationRow
  courts: SpaceRecord[]
}) {
  const router = useRouter()
  const canManage = useCan("reservations:manage")
  const { activities } = Route.useLoaderData()
  const [editOpen, setEditOpen] = useState(false)

  async function handleDelete() {
    try {
      await deleteReservation({ data: { id: next.id, scope: "all" } })
      await router.invalidate()
      toast.success("Serie eliminada")
    } catch (err) {
      toast.error("No se pudo eliminar la serie", {
        description: errorMessage(err, "Inténtalo de nuevo."),
      })
    }
  }

  if (!canManage) return null

  return (
    <>
      <NewReservationDrawer
        reservation={toReservationData(next)}
        seriesScope="all"
        courts={courts}
        activities={activities}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <RowActions
        onEdit={() => setEditOpen(true)}
        deleteLabel="Eliminar serie"
        deleteDescription="Se eliminan todas sus reservas que aún no terminaron. Las que ya terminaron se conservan, con su pago."
        onDelete={() => void handleDelete()}
      />
    </>
  )
}

const PAYMENT_BADGE: Record<
  string,
  { labelKey: string; variant: "default" | "secondary" | "outline" }
> = {
  paid: { labelKey: "Pagado", variant: "default" },
  partial: {
    labelKey: "Parcial",
    variant: "secondary",
  },
  unpaid: { labelKey: "Sin pagar", variant: "outline" },
}

const confirmationColumn: ColumnDef<ReservationRow> = {
  id: "confirmation",
  // Each of a series' dates has its own.
  accessorFn: (r) => (r.group ? "" : confirmationLabel(r.confirmation.status)),
  header: "Confirmación",
  cell: ({ row }) =>
    !row.original.group && (
      <ConfirmationBadge confirmation={row.original.confirmation} />
    ),
}

function buildColumns(
  courts: SpaceRecord[],
  showConfirmation: boolean
): ColumnDef<ReservationRow>[] {
  return [
    {
      accessorKey: "date",
      header: "Fecha",
      cell: ({ row }) => {
        const { date, series, group } = row.original
        // Nested under its series row, which already says it repeats.
        if (!series || row.depth > 0) return date
        if (!group) {
          return (
            <span className="inline-flex items-center gap-1.5">
              {date}
              <SeriesIcon rule={series.rule} label="Reserva recurrente" />
            </span>
          )
        }
        return (
          <div className="flex flex-col">
            <span className="inline-flex items-center gap-1.5">
              <SeriesIcon rule={series.rule} label="Reserva recurrente" />
              {describeRule(series.rule)}
            </span>
            <span className="text-xs text-muted-foreground">
              {group.next ? `Próxima: ${date}` : `Última: ${date}`}
            </span>
          </div>
        )
      },
    },
    {
      accessorKey: "spaceNumber",
      header: spaceNoun(courts),
      cell: ({ row }) => `# ${row.getValue<number>("spaceNumber")}`,
    },
    {
      accessorKey: "customerName",
      header: "Reservado para",
    },
    {
      accessorKey: "bookedBy",
      header: "Reservado por",
    },
    {
      accessorKey: "timeRange",
      header: "Hora",
      cell: ({ row }) => <TimeCell time={row.getValue<string>("timeRange")} />,
    },
    ...(showConfirmation ? [confirmationColumn] : []),
    {
      accessorKey: "paymentStatus",
      header: "Estado",
      meta: { className: "w-[384px] text-center" },
      cell: ({ row }) => {
        const { group } = row.original
        // A series row shows how many dates are left; each date has its
        // own payment.
        if (group) {
          const { remaining } = group
          return (
            <div className="flex flex-col items-center gap-0.5">
              <Badge variant={remaining > 0 ? "secondary" : "outline"}>
                {remaining > 0 ? "Activa" : "Finalizada"}
              </Badge>
              {remaining > 0 && (
                <span className="text-xs text-muted-foreground">
                  {remaining === 1 ? "1 restante" : `${remaining} restantes`}
                </span>
              )}
            </div>
          )
        }
        const badge =
          PAYMENT_BADGE[row.getValue<string>("paymentStatus")] ??
          PAYMENT_BADGE.unpaid
        return (
          <div className="flex justify-center">
            <Badge variant={badge.variant}>{badge.labelKey}</Badge>
          </div>
        )
      },
    },
    {
      id: "actions",
      enableSorting: false,
      meta: { className: "text-right" },
      cell: ({ row }) => {
        const { group } = row.original
        if (!group) {
          return (
            <ReservationActions reservation={row.original} courts={courts} />
          )
        }
        // A finished series has nothing left to edit; its bookings still
        // have their own menus.
        return group.next && <SeriesActions next={group.next} courts={courts} />
      },
    },
  ]
}

const CONFIRMATION_FILTER_LABELS: Record<ConfirmationFilter, string> = {
  all: "Todas las confirmaciones",
  notAsked: confirmationLabel(null),
  pending: confirmationLabel("pending"),
  confirmed: confirmationLabel("confirmed"),
  declined: confirmationLabel("declined"),
}

// --- Page ---

function ReservationsPage() {
  const router = useRouter()
  const canManage = useCan("reservations:manage")
  const { reservations, courts, settings, activities } = Route.useLoaderData()
  const communicationsEnabled = useCommunicationsEnabled()
  const columns = useMemo(
    () => buildColumns(courts, communicationsEnabled),
    [courts, communicationsEnabled]
  )
  const [confirmation, setConfirmation] = useState<ConfirmationFilter>("all")
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const all: ReservationRow[] = reservations.map((r) => ({
    ...r,
    timeRange: buildRange(r),
  }))
  // A series shows once, with its bookings nested; or every booking on its
  // own row, for scanning dates.
  const [allDates, setAllDates] = useState(false)
  // Filtered by confirmation, the dates that match show on their own: each
  // has its own answer.
  const rows =
    communicationsEnabled && confirmation !== "all"
      ? all.filter((r) =>
          matchesConfirmation(r.confirmation.status, confirmation)
        )
      : allDates
        ? all
        : toRows(all)

  const todayISO = format(new Date(), "yyyy-MM-dd")
  const todayReservations: TimelineItem[] = all
    .filter((r) => r.date === todayISO)
    .map((r) => ({
      id: r.id,
      spaceId: r.spaceId,
      label: r.customerName,
      startTime: r.startTime,
      durationMinutes: r.durationMinutes,
      detail: r.paymentStatus === "paid" ? undefined : "Sin pagar",
    }))

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Reservas"
        description="Administra las reservas de pistas."
        action={
          canManage && (
            <NewReservationDrawer
              courts={courts}
              activities={activities}
              onSaved={() => router.invalidate()}
              trigger={
                <Button size="sm">
                  <IconPlus className="size-4" />
                  {"Nueva reserva"}
                </Button>
              }
            />
          )
        }
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Cronograma de hoy</h2>
        <SpaceTimeline
          items={todayReservations}
          spaces={courts}
          settings={settings}
          hoveredId={hoveredId}
          onHover={setHoveredId}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Todas las reservas</h2>
        <DataTable
          columns={columns}
          data={rows}
          getSubRows={(r) => r.subRows}
          searchPlaceholder="Buscar reservas..."
          onRowHover={(r) => setHoveredId(r ? r.id : null)}
          isRowHighlighted={(r) => r.id === hoveredId}
          action={
            <div className="flex items-center gap-2 pr-2">
              {communicationsEnabled && (
                <Select
                  value={confirmation}
                  onValueChange={(value) =>
                    setConfirmation(value as ConfirmationFilter)
                  }
                >
                  <SelectTrigger
                    size="sm"
                    aria-label="Filtrar por confirmación"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONFIRMATION_FILTERS.map((filter) => (
                      <SelectItem key={filter} value={filter}>
                        {CONFIRMATION_FILTER_LABELS[filter]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Switch
                id="all-dates"
                checked={allDates}
                onCheckedChange={setAllDates}
              />
              <Label htmlFor="all-dates" className="font-normal">
                Ver todas las fechas
              </Label>
            </div>
          }
        />
      </section>
    </div>
  )
}
