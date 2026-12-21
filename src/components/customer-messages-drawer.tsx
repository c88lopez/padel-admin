import { useCallback, useEffect, useState } from "react"
import { format, parseISO } from "date-fns"
import { es } from "date-fns/locale"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import { listCustomerMessages } from "@/lib/communications.functions"
import type { CustomerMessage } from "@/lib/communications.functions"
import { errorMessage } from "@/lib/errors"
import { CHANNEL_LABELS, STATUS_LABELS } from "@/lib/message-log"

interface Props {
  customer: { id: string; fullName: string }
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * A customer's WhatsApp messages, newest first, in every club of the
 * organization: what the clubs sent and what the customer wrote.
 */
export function CustomerMessagesDrawer({
  customer,
  open,
  onOpenChange,
}: Props) {
  const [messages, setMessages] = useState<CustomerMessage[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  // Undefined until the first page: whether WhatsApp or Telegram can reach them.
  const [reachable, setReachable] = useState<boolean | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(
    async (from?: string) => {
      setLoading(true)
      setError(null)
      try {
        const page = await listCustomerMessages({
          data: { customerId: customer.id, cursor: from },
        })
        setReachable(page.phone !== null || page.telegram)
        setMessages((prev) =>
          from ? [...prev, ...page.messages] : page.messages
        )
        setCursor(page.nextCursor)
      } catch (e) {
        setError(errorMessage(e, "Inténtalo de nuevo."))
      } finally {
        setLoading(false)
      }
    },
    [customer.id]
  )

  useEffect(() => {
    if (!open) return
    setMessages([])
    setCursor(null)
    setReachable(undefined)
    void load()
  }, [open, load])

  return (
    <Drawer direction="right" open={open} onOpenChange={onOpenChange}>
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>Comunicaciones de {customer.fullName}</DrawerTitle>
          <DrawerDescription>
            Los mensajes de WhatsApp con su teléfono y de Telegram con su chat
            vinculado, en todos los clubes, de los últimos 12 meses.
          </DrawerDescription>
        </DrawerHeader>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-2">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {reachable === false && (
            <p className="text-sm text-muted-foreground">
              Su teléfono no es un número válido y no vinculó Telegram, así que
              no tiene mensajes. Si el teléfono es de otro país, guardalo con su
              código (por ejemplo +598).
            </p>
          )}
          {reachable && messages.length === 0 && !loading && !error && (
            <p className="text-sm text-muted-foreground">
              Todavía no hay mensajes.
            </p>
          )}
          <ol aria-label="Mensajes" className="flex flex-col gap-3">
            {messages.map((m) => (
              <MessageEntry key={m.id} message={m} />
            ))}
          </ol>
          {loading && (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          )}
          {cursor && !loading && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load(cursor)}
            >
              Cargar más
            </Button>
          )}
        </div>
      </SideDrawerContent>
    </Drawer>
  )
}

function MessageEntry({ message: m }: { message: CustomerMessage }) {
  const incoming = m.direction === "in"
  return (
    <li
      className={`flex flex-col gap-1 rounded-2xl border p-3 text-sm ${
        incoming ? "mr-8 bg-muted" : "ml-8"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>
          {format(parseISO(m.createdAt), "d MMM yyyy HH:mm", { locale: es })}
        </span>
        <Badge variant="outline">{CHANNEL_LABELS[m.channel]}</Badge>
        <Badge variant="outline">{m.kindLabel}</Badge>
        {m.clubName && <span>{m.clubName}</span>}
        {m.campaignName && <span>«{m.campaignName}»</span>}
        {m.sharedPhone && (
          <Badge
            variant="secondary"
            title="Se envió a otro cliente con este teléfono o chat"
          >
            {m.channel === "telegram"
              ? "Chat compartido"
              : "Teléfono compartido"}
          </Badge>
        )}
      </div>
      <p className="whitespace-pre-wrap">{m.body}</p>
      {!incoming && (
        <p
          className={`text-xs ${
            m.status === "failed" ? "text-destructive" : "text-muted-foreground"
          }`}
          title={m.error ?? undefined}
        >
          {STATUS_LABELS[m.status]}
        </p>
      )}
    </li>
  )
}
