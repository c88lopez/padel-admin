import { Link } from "@tanstack/react-router"
import { format } from "date-fns"
import { es } from "date-fns/locale"
import { Badge } from "@/components/ui/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { confirmationLabel } from "@/lib/reservation-confirmation"
import type { ConfirmationStatus } from "@/lib/reservation-confirmation"
import type { ReservationListItem } from "@/lib/reservations.functions"

type Confirmation = ReservationListItem["confirmation"]

const VARIANTS: Record<
  ConfirmationStatus,
  "default" | "secondary" | "destructive"
> = {
  pending: "secondary",
  confirmed: "default",
  declined: "destructive",
}

const when = (date: Date) => format(date, "d MMM HH:mm", { locale: es })

/** Whether the customer is coming, with what they answered on hover. */
export function ConfirmationBadge({
  confirmation: { status, response, respondedAt },
}: {
  confirmation: Confirmation
}) {
  const badge = (
    <Badge variant={status ? VARIANTS[status] : "outline"}>
      {confirmationLabel(status)}
    </Badge>
  )
  if (!response || !respondedAt) return badge
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0}>{badge}</span>
      </TooltipTrigger>
      <TooltipContent>{`«${response}» · ${when(respondedAt)}`}</TooltipContent>
    </Tooltip>
  )
}

/** The reservation drawer's Confirmación section. */
export function ConfirmationSection({
  reservation: { confirmation, hasCustomer, conversationId },
  showConversation,
}: {
  reservation: Pick<
    ReservationListItem,
    "confirmation" | "hasCustomer" | "conversationId"
  >
  // The inbox is only for who manages communications.
  showConversation: boolean
}) {
  const { requestedAt, response, respondedAt } = confirmation
  return (
    <section
      aria-label="Confirmación"
      className="flex flex-col gap-2 rounded-2xl border p-4 text-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">Confirmación</h3>
        <ConfirmationBadge confirmation={confirmation} />
      </div>
      {!hasCustomer && (
        <p className="text-muted-foreground">
          No recibe recordatorios: el nombre no coincide con un único cliente.
        </p>
      )}
      {requestedAt && (
        <p className="text-muted-foreground">
          {`Se le pidió el ${when(requestedAt)}`}
        </p>
      )}
      {response && respondedAt && (
        <p>{`Respondió «${response}» el ${when(respondedAt)}`}</p>
      )}
      {showConversation && conversationId && (
        <Link
          to="/communications/conversations"
          search={{ id: conversationId }}
          className="self-start underline underline-offset-4"
        >
          Ver conversación
        </Link>
      )}
    </section>
  )
}
