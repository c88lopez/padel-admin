import { useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import type { ColumnDef } from "@tanstack/react-table"
import { IconPlus } from "@tabler/icons-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/data-table"
import { RowActions } from "@/components/row-actions"
import { MessageTemplateDrawer } from "@/components/message-template-drawer"
import { TemplateStatusBadge } from "@/components/template-status-badge"
import { PageHeader } from "@/components/page-header"
import { errorMessage } from "@/lib/errors"
import {
  CATEGORY_LABELS,
  PURPOSE_LABELS,
  STATUS_LABELS,
} from "@/lib/message-templates"
import {
  deleteMessageTemplate,
  listMessageTemplates,
  refreshMessageTemplate,
  submitMessageTemplate,
} from "@/lib/message-templates.functions"
import type { MessageTemplateRecord } from "@/lib/message-templates.functions"

// The organization's WhatsApp templates, shared by its clubs. WhatsApp
// reviews each one before it can be sent.
export const Route = createFileRoute(
  "/_authenticated/communications/templates"
)({
  loader: () => listMessageTemplates(),
  component: TemplatesPage,
})

function TemplateActions({ template }: { template: MessageTemplateRecord }) {
  const router = useRouter()
  const [editOpen, setEditOpen] = useState(false)

  async function handleSubmit() {
    try {
      await submitMessageTemplate({ data: { id: template.id } })
      toast.success("Plantilla enviada a revisión", {
        description: "WhatsApp suele responder en minutos, a veces en un día.",
      })
      router.invalidate()
    } catch (error) {
      toast.error("No se pudo enviar a revisión", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  async function handleRefresh() {
    try {
      const fresh = await refreshMessageTemplate({ data: { id: template.id } })
      toast.success("Estado actualizado", {
        description: STATUS_LABELS[fresh.status],
      })
      router.invalidate()
    } catch (error) {
      toast.error("No se pudo actualizar el estado", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  const extraItems =
    template.status === "draft"
      ? [{ label: "Enviar a revisión", onClick: handleSubmit }]
      : [{ label: "Actualizar estado", onClick: handleRefresh }]

  async function handleDelete() {
    try {
      await deleteMessageTemplate({ data: { id: template.id } })
      toast.success("Plantilla eliminada", { description: template.name })
      router.invalidate()
    } catch (error) {
      toast.error("No se pudo eliminar la plantilla", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  return (
    <>
      <MessageTemplateDrawer
        template={template}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <RowActions
        extraItems={extraItems}
        onEdit={() => setEditOpen(true)}
        onDelete={template.system ? undefined : handleDelete}
      />
    </>
  )
}

const columns: ColumnDef<MessageTemplateRecord>[] = [
  { accessorKey: "name", header: "Nombre" },
  {
    id: "purpose",
    header: "Uso",
    accessorFn: (row) => PURPOSE_LABELS[row.purpose],
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        {PURPOSE_LABELS[row.original.purpose]}
        {row.original.system && <Badge variant="secondary">Sistema</Badge>}
      </div>
    ),
  },
  {
    id: "category",
    header: "Categoría",
    accessorFn: (row) => CATEGORY_LABELS[row.category],
  },
  {
    accessorKey: "status",
    header: "Estado",
    cell: ({ row }) => (
      <TemplateStatusBadge
        status={row.original.status}
        rejectionReason={row.original.rejectionReason}
      />
    ),
  },
  {
    id: "actions",
    enableSorting: false,
    meta: { className: "text-right" },
    cell: ({ row }) => <TemplateActions template={row.original} />,
  },
]

function TemplatesPage() {
  const router = useRouter()
  const templates = Route.useLoaderData()
  const [createOpen, setCreateOpen] = useState(false)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Plantillas"
        description={
          <>
            Los mensajes que se envían a tus clientes. Las comparten todos los
            clubes, y WhatsApp revisa cada una antes de poder usarla: creala o
            editala, y después Enviar a revisión desde su menú.
          </>
        }
        action={
          <>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <IconPlus className="size-4" />
              Nueva plantilla
            </Button>
            <MessageTemplateDrawer
              open={createOpen}
              onOpenChange={setCreateOpen}
              onSaved={() => router.invalidate()}
            />
          </>
        }
      />

      <DataTable
        columns={columns}
        data={templates}
        searchPlaceholder="Buscar plantillas..."
        enableExport={false}
      />
    </div>
  )
}
