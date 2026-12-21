import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { CostEstimate } from "@/components/cost-estimate"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Drawer,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { SKIP_LABELS, SKIP_REASONS } from "@/lib/campaign-recipients"
import { listCustomers } from "@/lib/customers.functions"
import type { CustomerListRecord } from "@/lib/customers.functions"
import type { CustomerGroupRecord } from "@/lib/customer-groups.functions"
import { errorMessage } from "@/lib/errors"
import {
  previewCampaign,
  sendCampaign,
} from "@/lib/message-campaigns.functions"
import type { CampaignPreview } from "@/lib/message-campaigns.functions"
import { CATEGORY_LABELS, isSendable } from "@/lib/message-templates"
import type { MessageTemplateRecord } from "@/lib/message-templates.functions"

// Customers shown at once while searching; the search narrows it down.
const MAX_SHOWN = 50

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  // The organization's broadcast templates: approved ones, and with a
  // Telegram bot the rest too.
  templates: MessageTemplateRecord[]
  groups: CustomerGroupRecord[]
  onSent: () => void
}

function toggle(set: Set<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set)
  if (on) next.add(id)
  else next.delete(id)
  return next
}

/**
 * Nuevo envío: an approved template to groups and customers, from the active
 * club's number. Revisar shows who gets it and who doesn't, and why, before
 * anything is sent.
 */
export function CampaignDrawer({
  open,
  onOpenChange,
  templates,
  groups,
  onSent,
}: Props) {
  // One id per dialog: sending twice is the same campaign, and the service's
  // idempotency keys come from it.
  const campaignId = useMemo(() => (open ? crypto.randomUUID() : ""), [open])
  const [templateId, setTemplateId] = useState("")
  const [groupIds, setGroupIds] = useState<Set<string>>(new Set())
  const [customerIds, setCustomerIds] = useState<Set<string>>(new Set())
  const [customers, setCustomers] = useState<CustomerListRecord[]>([])
  const [search, setSearch] = useState("")
  const [preview, setPreview] = useState<CampaignPreview | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTemplateId(templates.at(0)?.id ?? "")
    setGroupIds(new Set())
    setCustomerIds(new Set())
    setSearch("")
    setPreview(null)
    listCustomers({ data: {} })
      .then(setCustomers)
      .catch(() => setCustomers([]))
  }, [open, templates])

  // Any change to what's picked needs a new review.
  useEffect(() => setPreview(null), [templateId, groupIds, customerIds])

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return []
    return customers
      .filter(
        (c) => c.fullName.toLowerCase().includes(term) || c.phone.includes(term)
      )
      .slice(0, MAX_SHOWN)
  }, [customers, search])
  const picked = customers.filter((c) => customerIds.has(c.id))
  const request = {
    templateId,
    groupIds: [...groupIds],
    customerIds: [...customerIds],
  }
  const nothingPicked = groupIds.size === 0 && customerIds.size === 0

  async function review() {
    setBusy(true)
    try {
      setPreview(await previewCampaign({ data: request }))
    } catch (error) {
      toast.error("No se pudo preparar el envío", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    } finally {
      setBusy(false)
    }
  }

  async function send() {
    setBusy(true)
    try {
      const result = await sendCampaign({
        data: { id: campaignId, ...request },
      })
      toast.success("Envío en curso", {
        description: `${result.recipientCount} mensajes en camino.`,
      })
      onOpenChange(false)
      onSent()
    } catch (error) {
      toast.error("No se pudo enviar", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={onOpenChange}>
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>Nuevo envío</DrawerTitle>
          <DrawerDescription>
            Una plantilla, por Telegram a quienes lo vincularon y por el
            WhatsApp del club (una vez aprobada) al resto. Revisá a quiénes
            llega antes de enviarlo.
          </DrawerDescription>
        </DrawerHeader>
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2">
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay plantillas de envío para usar. Creá una en Plantillas y
              enviala a revisión.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="campaign-template">Plantilla</Label>
              <Select value={templateId} onValueChange={setTemplateId}>
                <SelectTrigger id="campaign-template">
                  <SelectValue placeholder="Elegí la plantilla" />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name} · {CATEGORY_LABELS[t.category]}
                      {isSendable(t.status)
                        ? ""
                        : " · solo Telegram hasta que WhatsApp la apruebe"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Grupos</legend>
            {groups.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Todavía no hay grupos.
              </p>
            ) : (
              groups.map((group) => (
                <div key={group.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`campaign-group-${group.id}`}
                    checked={groupIds.has(group.id)}
                    onCheckedChange={(on) =>
                      setGroupIds((s) => toggle(s, group.id, on === true))
                    }
                  />
                  <Label
                    htmlFor={`campaign-group-${group.id}`}
                    className="font-normal"
                  >
                    {group.name}{" "}
                    <span className="text-muted-foreground">
                      ({group.memberCount})
                    </span>
                  </Label>
                </div>
              ))
            )}
          </fieldset>

          <div className="flex flex-col gap-2">
            <Label htmlFor="campaign-customer-search">Clientes</Label>
            <Input
              id="campaign-customer-search"
              placeholder="Buscar por nombre o teléfono"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {[...picked, ...matches.filter((c) => !customerIds.has(c.id))].map(
              (c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`campaign-customer-${c.id}`}
                    checked={customerIds.has(c.id)}
                    onCheckedChange={(on) =>
                      setCustomerIds((s) => toggle(s, c.id, on === true))
                    }
                  />
                  <Label
                    htmlFor={`campaign-customer-${c.id}`}
                    className="font-normal"
                  >
                    {c.fullName}{" "}
                    <span className="text-muted-foreground">{c.phone}</span>
                  </Label>
                </div>
              )
            )}
          </div>

          {preview && <PreviewSummary preview={preview} />}
        </div>
        <DrawerFooter>
          {preview ? (
            <Button
              onClick={() => void send()}
              disabled={busy || preview.recipientCount === 0}
            >
              Enviar a {preview.recipientCount}{" "}
              {preview.recipientCount === 1 ? "persona" : "personas"}
            </Button>
          ) : (
            <Button
              onClick={() => void review()}
              disabled={busy || !templateId || nothingPicked}
            >
              Revisar
            </Button>
          )}
        </DrawerFooter>
      </SideDrawerContent>
    </Drawer>
  )
}

function PreviewSummary({ preview }: { preview: CampaignPreview }) {
  const tooMany = preview.recipientCount > preview.maxRecipients
  return (
    <section
      aria-label="Resumen del envío"
      className="flex flex-col gap-3 rounded-2xl border p-4 text-sm"
    >
      <p>
        Llega a <strong>{preview.recipientCount}</strong>{" "}
        {preview.recipientCount === 1 ? "persona" : "personas"}.
      </p>
      <ul aria-label="Por canal" className="flex flex-col gap-1">
        {preview.sender && (
          <li>
            WhatsApp, desde {preview.sender.displayPhone}:{" "}
            <strong>{preview.channels.whatsapp}</strong>
          </li>
        )}
        {preview.telegramBot && (
          <li>
            Telegram, desde @{preview.telegramBot}:{" "}
            <strong>{preview.channels.telegram}</strong>
          </li>
        )}
      </ul>
      {tooMany && (
        <p className="text-destructive">
          Un envío llega a {preview.maxRecipients} personas como máximo.
        </p>
      )}
      <p className="rounded-xl bg-muted p-3 whitespace-pre-wrap">
        {preview.preview}
      </p>
      <CostEstimate
        label="Costo estimado de Meta"
        estimate={preview.cost}
        note={`Cada mensaje de ${CATEGORY_LABELS[preview.category].toLowerCase()} entregado se cobra.`}
      />
      {preview.skipped.length > 0 && (
        <div>
          <p className="font-medium">No lo reciben {preview.skipped.length}:</p>
          <ul className="list-disc pl-5 text-muted-foreground">
            {SKIP_REASONS.filter((r) => preview.skipCounts[r]).map((r) => (
              <li key={r}>
                {SKIP_LABELS[r]}: {preview.skipCounts[r]} (
                {preview.skipped
                  .filter((s) => s.reason === r)
                  .slice(0, 5)
                  .map((s) => s.name)
                  .join(", ")}
                {(preview.skipCounts[r] ?? 0) > 5 ? "…" : ""})
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
