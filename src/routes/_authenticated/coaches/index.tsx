import { useMemo, useState } from "react"
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router"
import { z } from "zod"
import type { ColumnDef } from "@tanstack/react-table"
import { IconPlus } from "@tabler/icons-react"
import { parseISO } from "date-fns"
import { ageOn } from "@/lib/birth-date"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"
import { DataTable } from "@/components/data-table"
import { NewCoachDrawer } from "@/components/new-coach-drawer"
import { RowActions } from "@/components/row-actions"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  coachDeleteImpact,
  deleteCoach,
  listCoaches,
} from "@/lib/coaches.functions"
import type { CoachRecord } from "@/lib/coaches.functions"
import { listActivities } from "@/lib/activities.functions"
import type { ActivityRecord } from "@/lib/activities.functions"
import {
  activityDisplayName,
  activityProvides,
  getTemplate,
} from "@/lib/activities/templates"
import { useCan } from "@/hooks/use-permissions"

// `?activity=<id>` preselects the activity filter (the sidebar's activity
// groups link here with it).
const activitySearchSchema = z.object({ activity: z.string().optional() })

export const Route = createFileRoute("/_authenticated/coaches/")({
  validateSearch: activitySearchSchema,
  loader: async () => ({
    coaches: await listCoaches(),
    activities: await listActivities(),
  }),
  component: CoachesPage,
})

type DeleteImpact = Awaited<ReturnType<typeof coachDeleteImpact>>

// Coaches are shared by the organization's clubs, so deleting one reaches
// every club's classes.
function deleteDescription(impact: DeleteImpact): string {
  const base =
    "Se elimina en todos los clubes de la organización. Esta acción no se puede deshacer."
  if (impact.length === 0) return base
  const clubs = impact.map((c) => `${c.clubName} (${c.classes})`).join(", ")
  return `${base} Sus clases quedan sin entrenador: ${clubs}.`
}

function CoachActions({
  coach,
  activities,
}: {
  coach: CoachRecord
  activities: ActivityRecord[]
}) {
  const router = useRouter()
  const canManage = useCan("coaches:manage")
  const [editOpen, setEditOpen] = useState(false)
  // The classes, per club, that deleting leaves without a coach; set while
  // the confirmation is open.
  const [impact, setImpact] = useState<DeleteImpact | null>(null)

  async function askDelete() {
    try {
      setImpact(await coachDeleteImpact({ data: { id: coach.id } }))
    } catch {
      toast.error("No se pudo eliminar el entrenador", {
        description: "Inténtalo de nuevo.",
      })
    }
  }

  async function handleDelete() {
    setImpact(null)
    try {
      await deleteCoach({ data: { id: coach.id } })
      toast.success("Entrenador eliminado", { description: coach.name })
      router.invalidate()
    } catch {
      toast.error("No se pudo eliminar el entrenador", {
        description: "Inténtalo de nuevo.",
      })
    }
  }

  if (!canManage) return null

  return (
    <>
      <NewCoachDrawer
        coach={{
          id: coach.id,
          name: coach.name,
          phone: coach.phone,
          birthDate: coach.birthDate ? parseISO(coach.birthDate) : undefined,
          templateKeys: coach.templateKeys,
        }}
        activities={activities}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <RowActions
        onEdit={() => setEditOpen(true)}
        onDelete={askDelete}
        confirmDelete={false}
      />
      <AlertDialog
        open={impact !== null}
        onOpenChange={(open) => !open && setImpact(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar a {coach.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteDescription(impact ?? [])}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="text-destructive-foreground bg-destructive hover:bg-destructive/90"
              onClick={handleDelete}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function buildColumns(
  canManage: boolean,
  activities: ActivityRecord[],
  showActivities: boolean
): ColumnDef<CoachRecord>[] {
  // Named as this club calls them, else by the template's name (activities
  // the coach teaches in other clubs).
  const clubName = new Map(
    activities
      .filter((a) => activityProvides(a, "sessions"))
      .map((a) => [a.templateKey, activityDisplayName(a)])
  )
  const nameOf = (key: string) =>
    clubName.get(key) ?? getTemplate(key)?.name ?? key
  const columns: ColumnDef<CoachRecord>[] = [
    {
      accessorKey: "name",
      header: "Nombre completo",
    },
    ...(showActivities
      ? [
          {
            id: "activities",
            header: "Enseña",
            enableSorting: false,
            accessorFn: (c: CoachRecord) =>
              c.templateKeys.map(nameOf).join(", "),
          },
        ]
      : []),
    {
      accessorKey: "phone",
      header: "Teléfono",
      enableSorting: false,
    },
    {
      accessorKey: "birthDate",
      header: "Fecha de nacimiento",
      cell: ({ row }) => {
        const birthDate = row.getValue<string | null>("birthDate")
        return birthDate
          ? parseISO(birthDate).toLocaleDateString("en-GB", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })
          : "—"
      },
    },
    {
      id: "age",
      header: "Edad",
      cell: ({ row }) =>
        row.original.birthDate
          ? `${ageOn(row.original.birthDate, new Date())} años`
          : "—",
    },
  ]

  if (canManage) {
    columns.push({
      id: "actions",
      enableSorting: false,
      meta: { className: "text-right" },
      cell: ({ row }) => (
        <CoachActions coach={row.original} activities={activities} />
      ),
    })
  }

  return columns
}

function CoachesPage() {
  const router = useRouter()
  const canManage = useCan("coaches:manage")
  const { coaches, activities } = Route.useLoaderData()
  // With several activities that run classes, show and filter by activity.
  const teachable = activities.filter((a) => activityProvides(a, "sessions"))
  const showActivities = teachable.length > 1
  const navigate = useNavigate({ from: Route.fullPath })
  const { activity } = Route.useSearch()
  const filtered = showActivities
    ? teachable.find((a) => a.id === activity)
    : undefined
  const activityFilter = filtered?.id ?? "all"
  function setActivityFilter(value: string) {
    void navigate({
      search: { activity: value === "all" ? undefined : value },
      replace: true,
    })
  }
  const columns = useMemo(
    () => buildColumns(canManage, activities, showActivities),
    [canManage, activities, showActivities]
  )
  const visible = filtered
    ? coaches.filter((c) => c.templateKeys.includes(filtered.templateKey))
    : coaches

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Entrenadores"
        description="Los entrenadores de la organización, compartidos por sus clubes."
        action={
          canManage && (
            <NewCoachDrawer
              activities={activities}
              onSaved={() => router.invalidate()}
              trigger={
                <Button size="sm">
                  <IconPlus className="size-4" />
                  {"Nuevo entrenador"}
                </Button>
              }
            />
          )
        }
      />

      <DataTable
        columns={columns}
        data={visible}
        searchPlaceholder="Buscar entrenadores..."
        exportFileName="coaches"
        action={
          showActivities && (
            <Select value={activityFilter} onValueChange={setActivityFilter}>
              <SelectTrigger size="sm" className="w-44" aria-label="Actividad">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas las actividades</SelectItem>
                {teachable.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {activityDisplayName(a)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )
        }
      />
    </div>
  )
}
