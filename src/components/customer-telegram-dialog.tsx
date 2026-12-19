import { useCallback, useEffect, useState } from "react"
import { format } from "date-fns"
import { es } from "date-fns/locale"
import QRCode from "qrcode"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useCan } from "@/hooks/use-permissions"
import { CONSENT_LABELS } from "@/lib/communications"
import { errorMessage } from "@/lib/errors"
import {
  getCustomerTelegram,
  unlinkCustomerTelegram,
} from "@/lib/telegram.functions"

type Telegram = Awaited<ReturnType<typeof getCustomerTelegram>>

interface Props {
  customer: { id: string; fullName: string }
  open: boolean
  onOpenChange: (open: boolean) => void
}

// A customer's Telegram: whether a chat is linked to them, and their
// personal link (and its QR code) to link one. Opening the link starts the
// organization's bot, which links the chat.
export function CustomerTelegramDialog({
  customer,
  open,
  onOpenChange,
}: Props) {
  const canManage = useCan("communications:manage")
  const [telegram, setTelegram] = useState<Telegram | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const found = await getCustomerTelegram({
        data: { customerId: customer.id },
      })
      setTelegram(found)
      setQr(
        found.link ? await QRCode.toDataURL(found.link, { margin: 1 }) : null
      )
    } catch (e) {
      setError(errorMessage(e, "Inténtalo de nuevo."))
    }
  }, [customer.id])

  useEffect(() => {
    if (!open) return
    setTelegram(null)
    setQr(null)
    void load()
  }, [open, load])

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      toast.success("Link copiado")
    } catch {
      toast.error("No se pudo copiar el link")
    }
  }

  async function unlink() {
    try {
      await unlinkCustomerTelegram({ data: { customerId: customer.id } })
      toast.success("Telegram desvinculado", { description: customer.fullName })
      await load()
    } catch (e) {
      toast.error("No se pudo desvincular", {
        description: errorMessage(e, "Inténtalo de nuevo."),
      })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Telegram de {customer.fullName}</DialogTitle>
          <DialogDescription>
            Con Telegram vinculado, los mensajes le llegan por Telegram en lugar
            de WhatsApp.
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!telegram && !error && (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        )}
        {telegram && !telegram.botUsername && (
          <p className="text-sm text-muted-foreground">
            La organización todavía no tiene un bot de Telegram. Lo configura el
            equipo de la plataforma.
          </p>
        )}
        {telegram?.botUsername && (
          <div className="flex flex-col gap-4 text-sm">
            <p aria-label="Estado de Telegram">
              {telegram.contact
                ? `Vinculado el ${format(telegram.contact.linkedAt, "d MMM yyyy", { locale: es })} · ${CONSENT_LABELS[telegram.contact.consent]}.`
                : "Todavía no vinculó Telegram."}
            </p>
            {telegram.link && (
              <>
                <p className="text-muted-foreground">
                  Mandale su link o mostrale el código: al abrirlo, el bot @
                  {telegram.botUsername} lo vincula. Vence en 30 días.
                </p>
                <div className="flex gap-2">
                  <Input
                    readOnly
                    aria-label="Link de Telegram"
                    value={telegram.link}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <Button
                    variant="outline"
                    onClick={() => void copy(telegram.link ?? "")}
                  >
                    Copiar
                  </Button>
                </div>
                {qr && (
                  <img
                    src={qr}
                    alt="Código QR del link de Telegram"
                    className="size-48 self-center"
                  />
                )}
              </>
            )}
          </div>
        )}
        {canManage && telegram?.contact && (
          <DialogFooter>
            <Button variant="outline" onClick={() => void unlink()}>
              Desvincular
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
