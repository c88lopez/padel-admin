import { useMemo, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { z } from "zod"
import type { ColumnDef } from "@tanstack/react-table"
import {
  IconPlus,
  IconLayoutGrid,
  IconUsers,
  IconCalendar,
  IconMedal,
} from "@tabler/icons-react"
import { toast } from "sonner"
import { Bar, BarChart, XAxis, YAxis } from "recharts"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { ChartConfig } from "@/components/ui/chart"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import { DataTable } from "@/components/data-table"
import { NewCustomerDrawer } from "@/components/new-customer-drawer"
import { CustomerMessagesDrawer } from "@/components/customer-messages-drawer"
import { CustomerTelegramDialog } from "@/components/customer-telegram-dialog"
import { NewUserDrawer } from "@/components/new-user-drawer"
import { createUser } from "@/lib/users.functions"
import { RowActions } from "@/components/row-actions"
import { deleteCustomer, listCustomers } from "@/lib/customers.functions"
import { getCustomerStats } from "@/lib/stats.functions"
import { useCan } from "@/hooks/use-permissions"
import { useCommunicationsEnabled } from "@/hooks/use-communications"
import type { CustomerListRecord } from "@/lib/customers.functions"
import { listActivities } from "@/lib/activities.functions"
import { allLevels, levelRank, NO_LEVELS } from "@/lib/activities/levels"
import type { LevelScale } from "@/lib/activities/levels"
import {
  activityDisplayName,
  activityProvides,
} from "@/lib/activities/templates"
import { useCustomerView } from "@/hooks/use-customer-view"
import type { CustomerView } from "@/hooks/use-customer-view"
import { parseISO } from "date-fns"
import { AppError, errorMessage } from "@/lib/errors"
import { ageOn } from "@/lib/birth-date"

// `?activity=<id>` picks whose customers to list (padel players, pilates
// students); without it, the club's first active activity.
const searchSchema = z.object({ activity: z.string().optional() })

export const Route = createFileRoute("/_authenticated/customers")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => ({ activity: search.activity }),
  loader: async ({ deps }) => {
    const active = (await listActivities()).filter((a) => a.active)
    const activity = active.find((a) => a.id === deps.activity) ?? active.at(0)
    if (!activity)
      throw new AppError("errors.activity.notFound", "Actividad no encontrada.")
    return {
      activity,
      customers: await listCustomers({ data: { activityId: activity.id } }),
      stats: await getCustomerStats(),
    }
  },
  component: CustomersPage,
})

type Customer = CustomerListRecord

// Matching levels across groups (C4 and D4) share a chart color.
function levelFill(scale: LevelScale, level: string): string {
  return `var(--chart-${(Math.max(levelRank(scale, level), 0) % 5) + 1})`
}

function buildCategoryChartConfig(): ChartConfig {
  return {
    count: { label: "Jugadores" },
  }
}

// More advanced levels get a bolder badge.
function levelVariant(
  scale: LevelScale,
  level: string
): "default" | "secondary" | "outline" | undefined {
  const rank = levelRank(scale, level)
  if (rank < 0) return undefined
  if (rank <= 1) return "default"
  return rank <= 3 ? "secondary" : "outline"
}

function CustomerActions({
  customer,
  view,
}: {
  customer: Customer
  view: CustomerView
}) {
  const router = useRouter()
  const canManage = useCan("customers:manage")
  const canManageUsers = useCan("users:manage")
  const communicationsEnabled = useCommunicationsEnabled()
  const canViewMessages = useCan("communications:view") && communicationsEnabled
  const [editOpen, setEditOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const [messagesOpen, setMessagesOpen] = useState(false)
  const [telegramOpen, setTelegramOpen] = useState(false)

  async function handleDelete() {
    try {
      await deleteCustomer({
        data: { id: customer.id, activityId: view.activity.id },
      })
      toast.success(view.text("deleted"), {
        description: customer.fullName,
      })
      router.invalidate()
    } catch (err) {
      toast.error("No se pudo eliminar el cliente", {
        description: errorMessage(err, "Inténtalo de nuevo."),
      })
    }
  }

  if (!canManage && !canViewMessages) return null

  const extraItems = [
    ...(canViewMessages
      ? [
          { label: "Comunicaciones", onClick: () => setMessagesOpen(true) },
          { label: "Telegram", onClick: () => setTelegramOpen(true) },
        ]
      : []),
    ...(canManageUsers && !customer.hasAccount
      ? [{ label: "Crear usuario", onClick: () => setUserOpen(true) }]
      : []),
  ]

  return (
    <>
      {canViewMessages && (
        <>
          <CustomerMessagesDrawer
            customer={customer}
            open={messagesOpen}
            onOpenChange={setMessagesOpen}
          />
          <CustomerTelegramDialog
            customer={customer}
            open={telegramOpen}
            onOpenChange={setTelegramOpen}
          />
        </>
      )}
      {canManage && (
        <NewCustomerDrawer
          view={view}
          customer={{
            ...customer,
            birthDate: customer.birthDate
              ? parseISO(customer.birthDate)
              : undefined,
            category: customer.category ?? "",
          }}
          showWhatsappConsent={communicationsEnabled}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={() => router.invalidate()}
        />
      )}
      {canManageUsers && !customer.hasAccount && (
        <NewUserDrawer
          forCustomer={{
            id: customer.id,
            name: customer.fullName,
            email: customer.email,
          }}
          open={userOpen}
          onOpenChange={setUserOpen}
          onSave={async (data) => {
            await createUser({
              data: {
                name: data.name,
                email: data.email,
                role: data.role,
                password: data.password ?? "",
                customerId: customer.id,
              },
            })
            router.invalidate()
          }}
        />
      )}
      <RowActions
        extraItems={extraItems}
        onEdit={canManage ? () => setEditOpen(true) : undefined}
        onDelete={canManage ? handleDelete : undefined}
        deleteDescription={`Se quita de ${activityDisplayName(view.activity)} en todos los clubes de la organización, y se elimina si no queda en ninguna actividad.`}
      />
    </>
  )
}

function buildColumns(view: CustomerView): ColumnDef<Customer>[] {
  const { levelScale } = view
  const hasLevels = levelScale !== NO_LEVELS
  const columns: ColumnDef<Customer>[] = [
    {
      accessorKey: "fullName",
      header: "Nombre completo",
      cell: ({ row }) => (
        <span className="flex items-center gap-2">
          {row.original.fullName}
          {row.original.hasAccount && (
            <Badge variant="outline" title="Tiene un usuario con rol Jugador">
              Usuario
            </Badge>
          )}
        </span>
      ),
    },
    {
      accessorKey: "gender",
      header: "Género",
      cell: ({ row }) => {
        const gender = row.getValue<string>("gender")
        const label =
          gender === "Male"
            ? "Masculino"
            : gender === "Female"
              ? "Femenino"
              : gender
        return <span className="text-sm text-muted-foreground">{label}</span>
      },
    },
  ]
  if (hasLevels) {
    columns.push({
      accessorKey: "category",
      header: "Categoría",
      meta: { className: "w-[384px] text-center" },
      cell: ({ row }) => {
        const cat = row.getValue<string | null>("category")
        return cat ? (
          <div className="flex justify-center">
            <Badge variant={levelVariant(levelScale, cat)}>{cat}</Badge>
          </div>
        ) : null
      },
    })
  }
  columns.push(
    {
      accessorKey: "phone",
      header: "Teléfono",
      enableSorting: false,
    },
    {
      id: "age",
      header: "Edad",
      accessorFn: (p) =>
        p.birthDate ? ageOn(p.birthDate, new Date()) : undefined,
      sortUndefined: "last",
      cell: ({ getValue }) => getValue<number | undefined>() ?? "—",
    },
    {
      id: "actions",
      enableSorting: false,
      meta: { className: "text-right" },
      cell: ({ row }) => (
        <CustomerActions customer={row.original} view={view} />
      ),
    }
  )
  return columns
}

function CustomersPage() {
  const router = useRouter()
  const canManage = useCan("customers:manage")
  const { activity, customers, stats } = Route.useLoaderData()
  const communicationsEnabled = useCommunicationsEnabled()
  const view = useCustomerView(activity)
  const { levelScale } = view
  const hasLevels = levelScale !== NO_LEVELS
  const hasBookings = activityProvides(activity, "bookings")
  const columns = useMemo(() => buildColumns(view), [view])
  const categoryChartConfig = useMemo(() => buildCategoryChartConfig(), [])

  const maleCount = customers.filter((p) => p.gender === "Male").length
  const femaleCount = customers.filter((p) => p.gender === "Female").length

  const categoryDistribution = allLevels(levelScale).map((category) => ({
    category,
    count: customers.filter((p) => p.category === category).length,
    fill: levelFill(levelScale, category),
  }))

  const topCategory = categoryDistribution.reduce(
    (best, c) => (c.count > best.count ? c : best),
    { category: "—", count: 0 }
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={view.text("title")}
        description="Los clientes de la organización, compartidos por sus clubes."
        action={
          canManage && (
            <NewCustomerDrawer
              view={view}
              showWhatsappConsent={communicationsEnabled}
              onSaved={() => router.invalidate()}
              trigger={
                <Button size="sm">
                  <IconPlus className="size-4" />
                  {view.text("newButton")}
                </Button>
              }
            />
          )
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">
              {view.text("statsTotal")}
            </CardTitle>
            <IconUsers className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{customers.length}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {`${maleCount}H · ${femaleCount}M`}
            </p>
          </CardContent>
        </Card>

        {hasBookings && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">
                Más reservas
              </CardTitle>
              <IconCalendar className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="truncate text-xl font-bold">
                {stats.topReservationCustomer?.name ?? "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats.topReservationCustomer
                  ? stats.topReservationCustomer.count === 1
                    ? `${stats.topReservationCustomer.count} reserva`
                    : `${stats.topReservationCustomer.count} reservas`
                  : "Aún no hay reservas"}
              </p>
            </CardContent>
          </Card>
        )}

        {hasBookings && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">
                Pista más activa
              </CardTitle>
              <IconLayoutGrid className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="truncate text-xl font-bold">
                {stats.busiestCourt ? `Pista ${stats.busiestCourt.court}` : "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {stats.busiestCourt
                  ? stats.busiestCourt.count === 1
                    ? `${stats.busiestCourt.count} reserva`
                    : `${stats.busiestCourt.count} reservas`
                  : "Aún no hay reservas"}
              </p>
            </CardContent>
          </Card>
        )}

        {hasLevels && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">
                Categoría principal
              </CardTitle>
              <IconMedal className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-bold">{topCategory.category}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {topCategory.count === 1
                  ? `${topCategory.count} jugador`
                  : `${topCategory.count} jugadores`}
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Category distribution chart */}
      {hasLevels && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">
              Distribución por categoría
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={categoryChartConfig}
              className="h-40 w-full"
            >
              <BarChart data={categoryDistribution} barSize={28}>
                <XAxis
                  dataKey="category"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12 }}
                />
                <YAxis hide />
                <ChartTooltip
                  content={<ChartTooltipContent hideLabel />}
                  cursor={false}
                />
                <Bar dataKey="count" radius={4} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      )}

      <DataTable
        columns={columns}
        data={customers}
        searchPlaceholder={view.text("searchPlaceholder")}
      />
    </div>
  )
}
