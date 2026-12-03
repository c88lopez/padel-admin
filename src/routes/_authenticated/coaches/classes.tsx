import { useMemo, useState } from "react"
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router"
import { z } from "zod"
import type { ColumnDef } from "@tanstack/react-table"
import { IconPlus, IconRepeat } from "@tabler/icons-react"
import { format } from "date-fns"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DataTable } from "@/components/data-table"
import { PageHeader } from "@/components/page-header"
import { NewClassDrawer } from "@/components/new-class-drawer"
import { ClassAttendeesDrawer } from "@/components/class-attendees-drawer"
import { ClassAttendeesHover } from "@/components/class-attendees-hover"
import { SeriesScopeDialog } from "@/components/series-scope-dialog"
import { RowActions } from "@/components/row-actions"
import { SpaceTimeline } from "@/components/space-timeline"
import type { TimelineItem } from "@/components/space-timeline"
import { listClasses, deleteClass } from "@/lib/classes.functions"
import type { ClassRecord, SeriesScope } from "@/lib/classes.functions"
import { listCoaches } from "@/lib/coaches.functions"
import type { CoachRecord } from "@/lib/coaches.functions"
import { listSpaces } from "@/lib/spaces.functions"
import { getReservationSettings } from "@/lib/reservation-settings.functions"
import type { SpaceRecord } from "@/lib/spaces.functions"
import { listActivities } from "@/lib/activities.functions"
import type { ActivityRecord } from "@/lib/activities.functions"
import {
  activityDisplayName,
  activityProvides,
  spacesForBlock,
} from "@/lib/activities/templates"
import { spaceNoun, spaceNumberLabel } from "@/lib/activities/spaces"
import { classStatus, formatDuration } from "@/lib/classes"
import type { ClassStatus } from "@/lib/classes"
import { describeRule } from "@/lib/recurrence"
import type { RecurrenceRule } from "@/lib/recurrence"
import { groupBySeries } from "@/lib/series-groups"
import { useCan } from "@/hooks/use-permissions"

// `?activity=<id>` preselects the activity filter (the sidebar's activity
// groups link here with it).
const activitySearchSchema = z.object({ activity: z.string().optional() })

export const Route = createFileRoute("/_authenticated/coaches/classes")({
  validateSearch: activitySearchSchema,
  loader: async () => {
    const activities = await listActivities()
    return {
      classes: await listClasses(),
      coaches: await listCoaches(),
      // Only spaces whose activity runs classes.
      courts: spacesForBlock(await listSpaces(), activities, "sessions"),
      settings: await getReservationSettings(),
      activities,
    }
  },
  component: ClassesPage,
})

const statusVariant: Record<ClassStatus, "default" | "secondary" | "outline"> =
  {
    Upcoming: "secondary",
    Ongoing: "default",
    Completed: "outline",
  }

// A table row: a class, or a series shown once (its next class's fields, or
// its last one's once it's over) with its classes as nested rows.
type ClassRow = ClassRecord & {
  group?: { next: ClassRecord | null; remaining: number }
  subRows?: ClassRow[]
}

function isCompleted(c: ClassRecord): boolean {
  return classStatus(c.date, c.startTime, c.durationMinutes) === "Completed"
}

function toRows(classes: ClassRecord[], hideCompleted: boolean): ClassRow[] {
  return groupBySeries(classes, isCompleted).flatMap((group): ClassRow[] => {
    if (group.kind === "single") {
      return hideCompleted && isCompleted(group.item) ? [] : [group.item]
    }
    if (hideCompleted && !group.next) return []
    return [
      {
        ...(group.next ?? group.last),
        id: `series:${group.seriesId}`,
        group: { next: group.next, remaining: group.remaining },
        subRows: hideCompleted
          ? group.items.filter((c) => !isCompleted(c))
          : group.items,
      },
    ]
  })
}

function SeriesIcon({ rule }: { rule: RecurrenceRule }) {
  const skipped = rule.exdates.length
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <IconRepeat
          className="size-4 shrink-0 text-muted-foreground"
          aria-label="Clase recurrente"
          role="img"
        />
      </TooltipTrigger>
      <TooltipContent>
        <p>{describeRule(rule)}</p>
        {skipped > 0 && (
          <p>
            {skipped === 1
              ? `${skipped} fecha omitida`
              : `${skipped} fechas omitidas`}
          </p>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

// What the class drawers need to offer choices.
interface ClassOptions {
  coaches: CoachRecord[]
  courts: SpaceRecord[]
  activities: ActivityRecord[]
}

function ClassActions({
  coachClass,
  options,
}: {
  coachClass: ClassRecord
  options: ClassOptions
}) {
  const router = useRouter()
  const canManage = useCan("coaches:manage")
  const [editOpen, setEditOpen] = useState(false)
  const [attendeesOpen, setAttendeesOpen] = useState(false)
  const [deleteScopeOpen, setDeleteScopeOpen] = useState(false)

  async function handleDelete(scope: SeriesScope = "this") {
    try {
      await deleteClass({ data: { id: coachClass.id, scope } })
      // Reloaded first, so the toast shows with the list already updated.
      await router.invalidate()
      toast.success("Clase eliminada")
    } catch {
      toast.error("No se pudo eliminar la clase", {
        description: "Inténtalo de nuevo.",
      })
    }
  }

  if (!canManage) return null

  return (
    <>
      <NewClassDrawer
        {...options}
        coachClass={coachClass}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <ClassAttendeesDrawer
        classId={coachClass.id}
        capacity={coachClass.capacity}
        inSeries={!!coachClass.series}
        open={attendeesOpen}
        onOpenChange={setAttendeesOpen}
        onChanged={() => router.invalidate()}
      />
      <RowActions
        extraItems={[
          {
            label: "Inscriptos",
            onClick: () => setAttendeesOpen(true),
          },
        ]}
        onEdit={() => setEditOpen(true)}
        // A series' class asks which classes to delete instead.
        confirmDelete={!coachClass.series}
        onDelete={() =>
          coachClass.series ? setDeleteScopeOpen(true) : handleDelete()
        }
      />
      {coachClass.series && (
        <SeriesScopeDialog
          open={deleteScopeOpen}
          onOpenChange={setDeleteScopeOpen}
          title="Eliminar clase recurrente"
          actionLabel="Eliminar"
          destructive
          onConfirm={(scope) => void handleDelete(scope)}
        />
      )}
    </>
  )
}

// A series row's menu: edits and deletes apply to the whole series, through
// its next class.
function SeriesActions({
  next,
  options,
}: {
  next: ClassRecord
  options: ClassOptions
}) {
  const router = useRouter()
  const canManage = useCan("coaches:manage")
  const [editOpen, setEditOpen] = useState(false)
  const [attendeesOpen, setAttendeesOpen] = useState(false)

  async function handleDelete() {
    try {
      await deleteClass({ data: { id: next.id, scope: "all" } })
      await router.invalidate()
      toast.success("Serie eliminada")
    } catch {
      toast.error("No se pudo eliminar la serie", {
        description: "Inténtalo de nuevo.",
      })
    }
  }

  if (!canManage) return null

  return (
    <>
      <NewClassDrawer
        {...options}
        coachClass={next}
        seriesScope="all"
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <ClassAttendeesDrawer
        classId={next.id}
        capacity={next.capacity}
        inSeries
        wholeSeriesFrom={next.date}
        open={attendeesOpen}
        onOpenChange={setAttendeesOpen}
        onChanged={() => router.invalidate()}
      />
      <RowActions
        extraItems={[
          { label: "Inscriptos", onClick: () => setAttendeesOpen(true) },
        ]}
        onEdit={() => setEditOpen(true)}
        deleteLabel="Eliminar serie"
        deleteDescription="Se eliminan todas sus clases que aún no terminaron, con sus inscriptos. Las que ya terminaron se conservan."
        onDelete={() => void handleDelete()}
      />
    </>
  )
}

function buildColumns(
  canManage: boolean,
  options: ClassOptions,
  showActivity: boolean
): ColumnDef<ClassRow>[] {
  const activityName = new Map(
    options.activities.map((a) => [a.id, activityDisplayName(a)])
  )
  const statusLabel: Record<ClassStatus, string> = {
    Upcoming: "Próxima",
    Ongoing: "En curso",
    Completed: "Completada",
  }

  const columns: ColumnDef<ClassRow>[] = [
    {
      accessorKey: "coachName",
      header: "Entrenador",
    },
    ...(showActivity
      ? [
          {
            id: "activity",
            header: "Actividad",
            accessorFn: (c: ClassRow) => activityName.get(c.activityId),
          },
        ]
      : []),
    {
      accessorKey: "spaceNumber",
      header: spaceNoun(options.courts),
      cell: ({ row }) =>
        spaceNumberLabel(
          row.original.spaceType,
          row.getValue<number>("spaceNumber")
        ),
    },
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
              <SeriesIcon rule={series.rule} />
            </span>
          )
        }
        return (
          <div className="flex flex-col">
            <span className="inline-flex items-center gap-1.5">
              <SeriesIcon rule={series.rule} />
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
      accessorKey: "startTime",
      header: "Hora",
    },
    {
      id: "duration",
      header: "Duración",
      cell: ({ row }) => formatDuration(row.original.durationMinutes),
    },
    {
      id: "attendees",
      header: "Inscriptos",
      // "2 / 8", or just "2" without a limit.
      accessorFn: (c) =>
        c.capacity === null
          ? String(c.attendeeCount)
          : `${c.attendeeCount} / ${c.capacity}`,
      // Who signed up, on hover. A series row's count is its next class's.
      cell: ({ row, getValue }) => (
        <ClassAttendeesHover
          label={getValue<string>()}
          attendees={row.original.attendees}
        />
      ),
    },
    {
      id: "status",
      header: "Estado",
      meta: { className: "text-center" },
      cell: ({ row }) => {
        const c = row.original
        if (c.group) {
          const { remaining } = c.group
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
        const status = classStatus(c.date, c.startTime, c.durationMinutes)
        return (
          <div className="flex justify-center">
            <Badge variant={statusVariant[status]}>{statusLabel[status]}</Badge>
          </div>
        )
      },
    },
  ]

  if (canManage) {
    columns.push({
      id: "actions",
      enableSorting: false,
      meta: { className: "text-right" },
      cell: ({ row }) => {
        const { group } = row.original
        if (!group) {
          return <ClassActions coachClass={row.original} options={options} />
        }
        // A finished series has nothing left to edit; its classes still
        // have their own menus.
        return (
          group.next && <SeriesActions next={group.next} options={options} />
        )
      },
    })
  }

  return columns
}

function ClassesPage() {
  const router = useRouter()
  const canManage = useCan("coaches:manage")
  const { classes, coaches, courts, settings, activities } =
    Route.useLoaderData()
  const options = useMemo(
    () => ({ coaches, courts, activities }),
    [coaches, courts, activities]
  )
  // With several activities that run classes, show and filter by activity.
  const sessionActivities = activities.filter((a) =>
    activityProvides(a, "sessions")
  )
  const showActivity = sessionActivities.length > 1
  const navigate = useNavigate({ from: Route.fullPath })
  const { activity } = Route.useSearch()
  const activityFilter =
    showActivity && activity && sessionActivities.some((a) => a.id === activity)
      ? activity
      : "all"
  function setActivityFilter(value: string) {
    void navigate({
      search: { activity: value === "all" ? undefined : value },
      replace: true,
    })
  }
  const columns = useMemo(
    () => buildColumns(canManage, options, showActivity),
    [canManage, options, showActivity]
  )
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const filtered = classes.filter(
    (c) => activityFilter === "all" || c.activityId === activityFilter
  )
  const [hideCompleted, setHideCompleted] = useState(false)
  // A series shows once, with its classes nested; or every class on its own
  // row, for scanning dates.
  const [allDates, setAllDates] = useState(false)
  const rows: ClassRow[] = allDates
    ? filtered.filter((c) => !(hideCompleted && isCompleted(c)))
    : toRows(filtered, hideCompleted)

  const todayISO = format(new Date(), "yyyy-MM-dd")
  const todayClasses: TimelineItem[] = filtered
    .filter((c) => c.date === todayISO)
    .map((c) => ({
      id: c.id,
      spaceId: c.spaceId,
      label: c.coachName,
      startTime: c.startTime,
      durationMinutes: c.durationMinutes,
      detail: `${"Inscriptos"}: ${
        c.capacity === null
          ? c.attendeeCount
          : `${c.attendeeCount} / ${c.capacity}`
      }`,
    }))
  // Courts and studios are both numbered "# N", so with several activities
  // each one gets its own timeline.
  const timelines = showActivity
    ? sessionActivities
        .filter((a) => activityFilter === "all" || a.id === activityFilter)
        .map((a) => ({
          key: a.id,
          title: activityDisplayName(a),
          spaces: courts.filter((s) => s.activityId === a.id),
        }))
    : [{ key: "all", title: null, spaces: courts }]

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Clases"
        description="Clases dirigidas por entrenadores."
        action={
          canManage && (
            <NewClassDrawer
              {...options}
              onSaved={() => router.invalidate()}
              trigger={
                <Button size="sm">
                  <IconPlus className="size-4" />
                  {"Nueva clase"}
                </Button>
              }
            />
          )
        }
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Cronograma de hoy</h2>
        {timelines.map((timeline) => (
          <div key={timeline.key} className="flex flex-col gap-2">
            {timeline.title && (
              <h3 className="text-sm font-medium">{timeline.title}</h3>
            )}
            <SpaceTimeline
              items={todayClasses}
              spaces={timeline.spaces}
              settings={settings}
              hoveredId={hoveredId}
              onHover={setHoveredId}
            />
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Todas las clases</h2>
        <DataTable
          columns={columns}
          data={rows}
          getSubRows={(c) => c.subRows}
          searchPlaceholder="Buscar clases..."
          exportFileName="classes"
          onRowHover={(c) => setHoveredId(c ? c.id : null)}
          isRowHighlighted={(c) => c.id === hoveredId}
          action={
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 pr-2">
                <Switch
                  id="hide-completed"
                  checked={hideCompleted}
                  onCheckedChange={setHideCompleted}
                />
                <Label htmlFor="hide-completed" className="font-normal">
                  Ocultar completadas
                </Label>
              </div>
              <div className="flex items-center gap-2 pr-2">
                <Switch
                  id="all-dates"
                  checked={allDates}
                  onCheckedChange={setAllDates}
                />
                <Label htmlFor="all-dates" className="font-normal">
                  Ver todas las fechas
                </Label>
              </div>
              {showActivity && (
                <Select
                  value={activityFilter}
                  onValueChange={setActivityFilter}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-44"
                    aria-label="Actividad"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas las actividades</SelectItem>
                    {sessionActivities.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {activityDisplayName(a)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          }
        />
      </section>
    </div>
  )
}
