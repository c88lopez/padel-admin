import { useCallback, useEffect, useMemo, useState } from "react"
import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { format, isToday, parseISO } from "date-fns"
import { es } from "date-fns/locale"
import { toast } from "sonner"
import { z } from "zod"
import { ClubSelect, useMessageClubs } from "@/components/club-select"
import { NewCustomerDrawer } from "@/components/new-customer-drawer"
import { PageHeader } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useCustomerView } from "@/hooks/use-customer-view"
import { listActivities } from "@/lib/activities.functions"
import type { ActivitySummary } from "@/lib/activities/templates"
import {
  REPLY_MAX_LENGTH,
  contactLabel,
  conversationName,
} from "@/lib/conversations"
import {
  getConversation,
  linkConversation,
  listConversations,
  markConversationDone,
  replyToConversation,
  sendTemplateToConversation,
  setConversationTaken,
} from "@/lib/conversations.functions"
import type { ConversationDetail } from "@/lib/conversations.functions"
import { listCustomers } from "@/lib/customers.functions"
import type { CustomerListRecord } from "@/lib/customers.functions"
import { errorMessage } from "@/lib/errors"
import {
  CHANNEL_LABELS,
  STATUS_LABELS,
  messageKindLabel,
  metadataString,
} from "@/lib/message-log"
import { consentReason } from "@/lib/campaign-recipients"
import { isSendable, usesClubDetails } from "@/lib/message-templates"
import { listMessageTemplates } from "@/lib/message-templates.functions"
import type { MessageTemplateRecord } from "@/lib/message-templates.functions"
import { cn } from "@/lib/utils"

// The organization's inbox: what customers of every club write on WhatsApp and Telegram,
// the ones needing attention first. Staff answer here; outside WhatsApp's
// 24-hour window, only with an approved template.
export const Route = createFileRoute(
  "/_authenticated/communications/conversations"
)({
  validateSearch: z.object({ id: z.string().optional() }),
  loader: async () => {
    const [conversations, templates, activities] = await Promise.all([
      listConversations(),
      listMessageTemplates(),
      listActivities(),
    ])
    return {
      conversations,
      templates: templates.filter(
        (t) => t.purpose === "broadcast" && isSendable(t.status)
      ),
      activities,
    }
  },
  component: ConversationsPage,
})

// How often the open page looks for new messages.
const REFRESH_MS = 15_000

function when(date: Date | string | null): string {
  if (!date) return ""
  const d = typeof date === "string" ? parseISO(date) : date
  return format(d, isToday(d) ? "HH:mm" : "d MMM HH:mm", { locale: es })
}

function ConversationsPage() {
  const router = useRouter()
  const navigate = Route.useNavigate()
  const { id } = Route.useSearch()
  const { conversations, templates, activities } = Route.useLoaderData()

  useEffect(() => {
    const timer = setInterval(() => void router.invalidate(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [router])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Conversaciones"
        description="Lo que escriben los clientes de todos los clubes por WhatsApp y Telegram."
      />
      {conversations.length === 0 ? (
        <p className="rounded-2xl border p-6 text-sm text-muted-foreground">
          Todavía no hay conversaciones. Cuando un cliente escriba al WhatsApp o
          al bot de Telegram de la organización, aparece acá.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
          <nav aria-label="Conversaciones" className="flex flex-col gap-2">
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => void navigate({ search: { id: c.id } })}
                aria-current={c.id === id ? "true" : undefined}
                className={cn(
                  "flex flex-col gap-1 rounded-2xl border bg-card p-3 text-left text-sm transition-colors hover:bg-muted",
                  c.id === id && "border-primary"
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">
                    {conversationName(c)}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {when(c.lastMessageAt)}
                  </span>
                </span>
                <span className="truncate text-muted-foreground">
                  {c.lastMessageDirection === "out" && "Vos: "}
                  {c.lastMessageText}
                </span>
                <span className="flex flex-wrap gap-1">
                  <Badge variant="outline">{CHANNEL_LABELS[c.channel]}</Badge>
                  {c.clubName && <Badge variant="outline">{c.clubName}</Badge>}
                  {c.senderPhone && (
                    <Badge variant="outline">Al {c.senderPhone}</Badge>
                  )}
                  {c.needsAttention && <Badge>Necesita atención</Badge>}
                  {!c.customerId && (
                    <Badge variant="secondary">Sin cliente</Badge>
                  )}
                </span>
              </button>
            ))}
          </nav>
          {id ? (
            <ConversationPane
              key={id}
              id={id}
              templates={templates}
              activities={activities}
              onChanged={() => void router.invalidate()}
            />
          ) : (
            <p className="hidden items-center justify-center rounded-2xl border p-6 text-sm text-muted-foreground lg:flex">
              Elegí una conversación.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function ConversationPane({
  id,
  templates,
  activities,
  onChanged,
}: {
  id: string
  templates: MessageTemplateRecord[]
  activities: ActivitySummary[]
  onChanged: () => void
}) {
  const [detail, setDetail] = useState<ConversationDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setDetail(await getConversation({ data: { id } }))
      setError(null)
    } catch (err) {
      setError(errorMessage(err, "No se pudo cargar la conversación."))
    }
  }, [id])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  async function act(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await action()
      toast.success(done)
      await load()
      onChanged()
    } catch (err) {
      toast.error("No se pudo hacer", {
        description: errorMessage(err, "Inténtalo de nuevo."),
      })
    } finally {
      setBusy(false)
    }
  }

  // Once loaded, a failed refresh only shows a notice: unmounting the pane
  // would lose a reply being typed or a dialog left open.
  if (error && !detail)
    return (
      <p className="rounded-2xl border p-6 text-sm text-destructive">{error}</p>
    )
  if (!detail)
    return (
      <p className="rounded-2xl border p-6 text-sm text-muted-foreground">
        Cargando…
      </p>
    )

  return (
    <section
      aria-label={`Conversación con ${conversationName(detail)}`}
      className="flex min-h-[32rem] flex-col gap-3 rounded-2xl border bg-card p-4"
    >
      {error && (
        <p role="status" className="text-sm text-destructive">
          {error} Se reintenta sola.
        </p>
      )}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <h2 className="font-medium">{conversationName(detail)}</h2>
          <p className="text-sm text-muted-foreground">
            {CHANNEL_LABELS[detail.channel]} · {contactLabel(detail)}
            {detail.senderPhone ? ` · escribe al ${detail.senderPhone}` : ""}
            {detail.clubName ? ` · ${detail.clubName}` : ""}
            {detail.customerId && detail.contactName
              ? ` · ${detail.contactName}`
              : ""}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {detail.needsAttention && <Badge>Necesita atención</Badge>}
            {detail.takenOver && (
              <Badge variant="secondary">La atiende el equipo</Badge>
            )}
            {detail.customerId && (
              <Link
                to="/customers"
                className="text-sm text-primary underline-offset-4 hover:underline"
              >
                Ver clientes
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {detail.needsAttention && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void act(
                  () => markConversationDone({ data: { id } }),
                  "Marcada como atendida"
                )
              }
            >
              Marcar como atendida
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void act(
                () =>
                  setConversationTaken({
                    data: { id, takenOver: !detail.takenOver },
                  }),
                detail.takenOver
                  ? "Conversación devuelta al asistente"
                  : "Conversación tomada"
              )
            }
          >
            {detail.takenOver ? "Devolver al asistente" : "Tomar conversación"}
          </Button>
        </div>
      </header>

      {!detail.customerId && (
        <UnknownContact
          detail={detail}
          activities={activities}
          busy={busy}
          onLink={(customerId) =>
            void act(
              () => linkConversation({ data: { id, customerId } }),
              "Conversación vinculada al cliente"
            )
          }
          onCreated={() => void load().then(onChanged)}
        />
      )}

      <ol aria-label="Mensajes" className="flex flex-1 flex-col gap-2">
        {detail.messages.map((m) => (
          <li
            key={m.id}
            className={cn(
              "max-w-[80%] rounded-2xl px-3 py-2 text-sm",
              m.direction === "in"
                ? "self-start bg-muted"
                : "self-end bg-primary/10"
            )}
          >
            <p className="whitespace-pre-wrap">{m.body}</p>
            {metadataString(m.metadata, "handOffReason") && (
              <p className="mt-1 text-xs text-muted-foreground">
                Pasó al equipo: {metadataString(m.metadata, "handOffReason")}
              </p>
            )}
            <p
              className={cn(
                "mt-1 text-xs text-muted-foreground",
                m.status === "failed" && "text-destructive"
              )}
              title={m.error ?? undefined}
            >
              {when(m.createdAt)}
              {m.direction === "out" &&
                ` · ${messageKindLabel("out", metadataString(m.metadata, "purpose"))} · ${STATUS_LABELS[m.status]}`}
            </p>
          </li>
        ))}
      </ol>

      <Composer
        detail={detail}
        templates={templates}
        onSent={() => void load().then(onChanged)}
      />
    </section>
  )
}

function UnknownContact({
  detail,
  activities,
  busy,
  onLink,
  onCreated,
}: {
  detail: ConversationDetail
  activities: ActivitySummary[]
  busy: boolean
  onLink: (customerId: string) => void
  onCreated: () => void
}) {
  const [linking, setLinking] = useState(false)
  const [creating, setCreating] = useState(false)
  const activity = activities.find((a) => a.active) ?? activities.at(0)

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-muted p-3 text-sm">
      {detail.candidates.length > 1 ? (
        <>
          <p>
            Este {detail.channel === "telegram" ? "chat" : "teléfono"} es de
            varios clientes. ¿Quién escribe?
          </p>
          <div className="flex flex-wrap gap-2">
            {detail.candidates.map((c) => (
              <Button
                key={c.id}
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => onLink(c.id)}
              >
                {c.fullName}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <p>Ningún cliente tiene este número.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => setLinking(true)}
        >
          Vincular a cliente
        </Button>
        {detail.channel === "whatsapp" && activity && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setCreating(true)}
          >
            Crear cliente
          </Button>
        )}
      </div>
      <LinkCustomerDialog
        open={linking}
        onOpenChange={setLinking}
        onPick={(customerId) => {
          setLinking(false)
          onLink(customerId)
        }}
      />
      {activity && (
        <CreateCustomer
          activity={activity}
          open={creating}
          onOpenChange={setCreating}
          prefill={{
            fullName: detail.contactName,
            phone: `+${detail.contactId}`,
          }}
          onSaved={onCreated}
        />
      )}
    </div>
  )
}

function CreateCustomer({
  activity,
  ...props
}: {
  activity: ActivitySummary
  open: boolean
  onOpenChange: (open: boolean) => void
  prefill: { fullName: string; phone: string }
  onSaved: () => void
}) {
  const view = useCustomerView(activity)
  return <NewCustomerDrawer view={view} showWhatsappConsent {...props} />
}

// Customers shown at once while searching.
const MAX_SHOWN = 20

function LinkCustomerDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (customerId: string) => void
}) {
  const [customers, setCustomers] = useState<CustomerListRecord[]>([])
  const [search, setSearch] = useState("")

  useEffect(() => {
    if (!open) return
    setSearch("")
    listCustomers({ data: {} })
      .then(setCustomers)
      .catch(() => setCustomers([]))
  }, [open])

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return []
    return customers
      .filter(
        (c) => c.fullName.toLowerCase().includes(term) || c.phone.includes(term)
      )
      .slice(0, MAX_SHOWN)
  }, [customers, search])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Vincular a cliente</DialogTitle>
          <DialogDescription>
            Por ejemplo, si escribe desde otro teléfono que el que tiene
            cargado.
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label="Buscar cliente"
          placeholder="Buscar por nombre o teléfono"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <ul className="flex flex-col gap-1">
          {matches.map((c) => (
            <li key={c.id}>
              <Button
                variant="ghost"
                className="w-full justify-start"
                onClick={() => onPick(c.id)}
              >
                {c.fullName}
                <span className="text-muted-foreground">{c.phone}</span>
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

function Composer({
  detail,
  templates,
  onSent,
}: {
  detail: ConversationDetail
  templates: MessageTemplateRecord[]
  onSent: () => void
}) {
  // One key per message typed: sending again after a lost answer doesn't
  // send it twice.
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [text, setText] = useState("")
  const [templateId, setTemplateId] = useState("")
  const { clubs, onlyClubId } = useMessageClubs()
  // Only set once picked: until then, the conversation's club.
  const [pickedClubId, setPickedClubId] = useState("")
  const [busy, setBusy] = useState(false)

  async function send(action: () => Promise<unknown>) {
    setBusy(true)
    try {
      await action()
      setText("")
      setTemplateId("")
      setKey(crypto.randomUUID())
      onSent()
    } catch (err) {
      toast.error("No se pudo enviar", {
        description: errorMessage(err, "Inténtalo de nuevo."),
      })
    } finally {
      setBusy(false)
    }
  }

  const template = templates.find((t) => t.id === templateId)
  const needsClub = template !== undefined && usesClubDetails(template.body)
  const clubId = pickedClubId || detail.clubId || onlyClubId

  // Only what the phone's consent allows: promotions need a yes.
  const allowed = templates.filter(
    (t) => !detail.consent || !consentReason(detail.consent, t.category)
  )

  if (!detail.window.open)
    return (
      <div className="flex flex-col gap-2 border-t pt-3 text-sm">
        <p className="text-muted-foreground">
          Pasaron 24 horas desde su último mensaje: por WhatsApp solo se le
          puede escribir con una plantilla aprobada.
        </p>
        {detail.consent === "opted_out" ? (
          <p className="text-muted-foreground">
            Se dio de baja de los mensajes: no se le pueden enviar plantillas.
          </p>
        ) : allowed.length === 0 ? (
          <p className="text-muted-foreground">
            {templates.length === 0
              ? "No hay plantillas de envío aprobadas."
              : "No aceptó promociones, y no hay plantillas de servicio aprobadas."}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger aria-label="Plantilla" className="sm:w-72">
                <SelectValue placeholder="Elegí la plantilla" />
              </SelectTrigger>
              <SelectContent>
                {allowed.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {needsClub && clubs.length > 1 && (
              <ClubSelect
                clubs={clubs}
                value={clubId}
                onChange={setPickedClubId}
                className="sm:w-56"
              />
            )}
            <Button
              disabled={busy || !templateId || (needsClub && !clubId)}
              onClick={() =>
                void send(() =>
                  sendTemplateToConversation({
                    data: {
                      id: detail.id,
                      key,
                      templateId,
                      clubId: needsClub ? clubId : null,
                    },
                  })
                )
              }
            >
              Enviar plantilla
            </Button>
          </div>
        )}
      </div>
    )

  return (
    <form
      className="flex flex-col gap-2 border-t pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        void send(() =>
          replyToConversation({ data: { id: detail.id, key, text } })
        )
      }}
    >
      <Textarea
        aria-label="Respuesta"
        rows={3}
        maxLength={REPLY_MAX_LENGTH}
        placeholder="Escribí una respuesta"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {detail.window.expiresAt
            ? `Se puede responder con texto libre hasta las ${when(detail.window.expiresAt)}.`
            : ""}
        </p>
        <Button type="submit" disabled={busy || !text.trim()}>
          Enviar
        </Button>
      </div>
    </form>
  )
}
