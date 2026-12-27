import { useEffect, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import type { ColumnDef } from "@tanstack/react-table"
import { IconSend } from "@tabler/icons-react"
import { format } from "date-fns"
import { es } from "date-fns/locale"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { DataTable } from "@/components/data-table"
import { RowActions } from "@/components/row-actions"
import { CampaignDrawer } from "@/components/campaign-drawer"
import { PageHeader } from "@/components/page-header"
import { listWhatsappSenders } from "@/lib/communications.functions"
import { errorMessage } from "@/lib/errors"
import { listCustomerGroups } from "@/lib/customer-groups.functions"
import {
  getCampaignDelivery,
  listCampaigns,
} from "@/lib/message-campaigns.functions"
import type { CampaignRecord } from "@/lib/message-campaigns.functions"
import type { DeliveryCounts } from "@/lib/message-log"
import { isSendable } from "@/lib/message-templates"
import { listMessageTemplates } from "@/lib/message-templates.functions"
import { getTelegramBotUsername } from "@/lib/telegram.functions"

// The organization's broadcasts: a template to groups and customers, on
// Telegram to those linked and on WhatsApp (once approved) to the rest, and how each one went (read from the communications service).
export const Route = createFileRoute(
  "/_authenticated/communications/campaigns"
)({
  loader: async () => {
    const [campaigns, templates, groups, telegramBot, senders] =
      await Promise.all([
        listCampaigns(),
        listMessageTemplates(),
        listCustomerGroups(),
        getTelegramBotUsername(),
        listWhatsappSenders(),
      ])
    return {
      campaigns,
      // With a Telegram bot, a template goes to linked customers before
      // WhatsApp approves it.
      templates: templates.filter(
        (t) =>
          t.purpose === "broadcast" &&
          (telegramBot !== null || isSendable(t.status))
      ),
      groups,
      senders,
    }
  },
  component: CampaignsPage,
})

const DELIVERY_ROWS: { key: keyof DeliveryCounts; label: string }[] = [
  { key: "total", label: "Mensajes" },
  { key: "queued", label: "En cola" },
  { key: "sent", label: "Enviados" },
  { key: "delivered", label: "Entregados" },
  { key: "read", label: "Leídos" },
  { key: "failed", label: "Fallidos" },
]

function DeliveryDialog({
  campaign,
  open,
  onOpenChange,
}: {
  campaign: CampaignRecord
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [counts, setCounts] = useState<DeliveryCounts | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setCounts(null)
    setError(null)
    getCampaignDelivery({ data: { id: campaign.id } })
      .then(setCounts)
      .catch((e: unknown) => setError(errorMessage(e, "Inténtalo de nuevo.")))
  }, [open, campaign.id])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Entregas de «{campaign.templateName}»</DialogTitle>
          <DialogDescription>
            Según WhatsApp. Leídos solo cuenta a quienes tienen las
            confirmaciones de lectura activadas.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : counts ? (
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {DELIVERY_ROWS.map((row) => (
              <div key={row.key} className="contents">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd className="font-medium">{counts[row.key]}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        )}
      </DialogContent>
    </Dialog>
  )
}

function CampaignActions({ campaign }: { campaign: CampaignRecord }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <DeliveryDialog campaign={campaign} open={open} onOpenChange={setOpen} />
      <RowActions
        extraItems={[{ label: "Ver entregas", onClick: () => setOpen(true) }]}
      />
    </>
  )
}

const columns: ColumnDef<CampaignRecord>[] = [
  {
    id: "createdAt",
    header: "Fecha",
    accessorFn: (row) => row.createdAt.getTime(),
    cell: ({ row }) =>
      format(row.original.createdAt, "d MMM yyyy HH:mm", { locale: es }),
  },
  { accessorKey: "templateName", header: "Plantilla" },
  {
    id: "club",
    header: "Club",
    accessorFn: (row) => row.clubName ?? "",
    cell: ({ row }) =>
      row.original.clubName ?? <span className="text-muted-foreground">—</span>,
  },
  { accessorKey: "recipientCount", header: "Destinatarios" },
  { accessorKey: "skippedCount", header: "Omitidos" },
  {
    id: "createdBy",
    header: "Enviado por",
    accessorFn: (row) => row.createdByName ?? "",
  },
  {
    id: "actions",
    enableSorting: false,
    meta: { className: "text-right" },
    cell: ({ row }) => <CampaignActions campaign={row.original} />,
  },
]

function CampaignsPage() {
  const router = useRouter()
  const { campaigns, templates, groups, senders } = Route.useLoaderData()
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Envíos"
        description={
          <>
            Mensajes a grupos y clientes de toda la organización. Las
            promociones solo llegan a quienes las aceptaron.
          </>
        }
        action={
          <>
            <Button size="sm" onClick={() => setOpen(true)}>
              <IconSend className="size-4" />
              Nuevo envío
            </Button>
            <CampaignDrawer
              open={open}
              onOpenChange={setOpen}
              templates={templates}
              groups={groups}
              senders={senders}
              onSent={() => void router.invalidate()}
            />
          </>
        }
      />

      <DataTable
        columns={columns}
        data={campaigns}
        searchPlaceholder="Buscar envíos..."
        enableExport={false}
      />
    </div>
  )
}
