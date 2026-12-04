import { IconRepeat } from "@tabler/icons-react"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { describeRule } from "@/lib/recurrence"
import type { RecurrenceRule } from "@/lib/recurrence"

interface Props {
  rule: RecurrenceRule
  // What repeats, for screen readers: "Clase recurrente".
  label: string
}

/** Marks a series' row; its tooltip says how it repeats. */
export function SeriesIcon({ rule, label }: Props) {
  const skipped = rule.exdates.length
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <IconRepeat
          className="size-4 shrink-0 text-muted-foreground"
          aria-label={label}
          role="img"
        />
      </TooltipTrigger>
      <TooltipContent>
        <p>{describeRule(rule)}</p>
        {skipped > 0 && (
          <p>
            {skipped === 1
              ? `${skipped} fecha omitida`
              : `${skipped} fechas omitidas`}
          </p>
        )}
      </TooltipContent>
    </Tooltip>
  )
}
