import { useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import type { ColumnDef } from "@tanstack/react-table"
import { IconPlus } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { DataTable } from "@/components/data-table"
import { RowActions } from "@/components/row-actions"
import { CustomerGroupDrawer } from "@/components/customer-group-drawer"
import { CustomerGroupMembersDrawer } from "@/components/customer-group-members-drawer"
import { PageHeader } from "@/components/page-header"
import { errorMessage } from "@/lib/errors"
import {
  deleteCustomerGroup,
  listCustomerGroups,
} from "@/lib/customer-groups.functions"
import type { CustomerGroupRecord } from "@/lib/customer-groups.functions"

// Groups of the organization's customers, to send messages to.
export const Route = createFileRoute("/_authenticated/communications/groups")({
  loader: () => listCustomerGroups(),
  component: GroupsPage,
})

function GroupActions({ group }: { group: CustomerGroupRecord }) {
  const router = useRouter()
  const [editOpen, setEditOpen] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)

  async function handleDelete() {
    try {
      await deleteCustomerGroup({ data: { id: group.id } })
      toast.success("Grupo eliminado", { description: group.name })
      router.invalidate()
    } catch (error) {
      toast.error("No se pudo eliminar el grupo", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  return (
    <>
      <CustomerGroupDrawer
        group={group}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <CustomerGroupMembersDrawer
        group={group}
        open={membersOpen}
        onOpenChange={setMembersOpen}
        onChanged={() => router.invalidate()}
      />
      <RowActions
        extraItems={[
          { label: "Miembros", onClick: () => setMembersOpen(true) },
        ]}
        onEdit={() => setEditOpen(true)}
        onDelete={handleDelete}
        deleteDescription="Se elimina el grupo, no sus clientes."
      />
    </>
  )
}

const columns: ColumnDef<CustomerGroupRecord>[] = [
  { accessorKey: "name", header: "Nombre" },
  {
    accessorKey: "description",
    header: "Descripción",
    cell: ({ row }) =>
      row.original.description || (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    accessorKey: "memberCount",
    header: "Miembros",
    cell: ({ row }) => <MemberCount group={row.original} />,
  },
  {
    id: "actions",
    enableSorting: false,
    meta: { className: "text-right" },
    cell: ({ row }) => <GroupActions group={row.original} />,
  },
]

// The count, with the members' names on hover (the first ones, for a big
// group).
function MemberCount({ group }: { group: CustomerGroupRecord }) {
  if (group.memberCount === 0) return <>0</>
  const more = group.memberCount - group.memberNames.length
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="cursor-help underline decoration-dotted underline-offset-4"
        >
          {group.memberCount}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        <ul aria-label={`Miembros de ${group.name}`}>
          {group.memberNames.map((name, i) => (
            <li key={`${name}-${i}`}>{name}</li>
          ))}
          {more > 0 && <li>y {more} más</li>}
        </ul>
      </TooltipContent>
    </Tooltip>
  )
}

function GroupsPage() {
  const router = useRouter()
  const groups = Route.useLoaderData()
  const [createOpen, setCreateOpen] = useState(false)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Grupos"
        description={
          <>
            Grupos de clientes para enviarles mensajes. Son de la organización:
            los comparten todos los clubes.
          </>
        }
        action={
          <>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <IconPlus className="size-4" />
              Nuevo grupo
            </Button>
            <CustomerGroupDrawer
              open={createOpen}
              onOpenChange={setCreateOpen}
              onSaved={() => router.invalidate()}
            />
          </>
        }
      />

      <DataTable
        columns={columns}
        data={groups}
        searchPlaceholder="Buscar grupos..."
        enableExport={false}
      />
    </div>
  )
}
