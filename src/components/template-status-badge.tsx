import { Badge } from "@/components/ui/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { STATUS_LABELS } from "@/lib/message-templates"
import type { TemplateStatus } from "@/lib/message-templates"

const VARIANTS: Record<
  TemplateStatus,
  "default" | "secondary" | "outline" | "destructive"
> = {
  draft: "outline",
  pending: "secondary",
  approved: "default",
  rejected: "destructive",
  paused: "secondary",
  disabled: "outline",
}

/**
 * A template's Meta review status. A rejected one shows Meta's reason in a
 * tooltip.
 */
export function TemplateStatusBadge({
  status,
  rejectionReason,
}: {
  status: TemplateStatus
  rejectionReason: string | null
}) {
  const badge = (
    <Badge variant={VARIANTS[status]}>{STATUS_LABELS[status]}</Badge>
  )
  if (status !== "rejected" || !rejectionReason) return badge
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex cursor-help">
          {badge}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        Motivo del rechazo: {rejectionReason}
      </TooltipContent>
    </Tooltip>
  )
}
