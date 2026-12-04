import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { RecurrenceDialog } from "@/components/recurrence-dialog"
import { CUSTOMIZE } from "@/hooks/use-recurrence"
import type { Recurrence } from "@/hooks/use-recurrence"
import { describeRule, presetLabel } from "@/lib/recurrence"
import { SERIES_NOUNS } from "@/lib/series"
import type { SeriesKind } from "@/lib/series"

interface Props {
  recurrence: Recurrence
  startDate: string | null
  // What the series makes, for the count it shows.
  kind: SeriesKind
}

/** A drawer's Repeat select, with its Custom… dialog. */
export function RepeatField({ recurrence, startDate, kind }: Props) {
  const { series, presets, customForDate, preview, rule } = recurrence
  const noun = SERIES_NOUNS[kind]
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="repeat">Repetir</Label>
      <Select
        value={recurrence.repeat}
        onValueChange={recurrence.changeRepeat}
        disabled={!startDate}
      >
        <SelectTrigger id="repeat">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {presets
            .filter((preset) => !series || preset.rule)
            .map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {presetLabel(preset)}
              </SelectItem>
            ))}
          {customForDate && (
            <SelectItem value="custom">
              {describeRule(customForDate)}
            </SelectItem>
          )}
          <SelectItem value={CUSTOMIZE}>Personalizar…</SelectItem>
        </SelectContent>
      </Select>
      {/* The select already shows the rule; this says what it creates. */}
      {preview && (
        <p className="text-sm text-muted-foreground">
          {preview.capped
            ? preview.count === 1
              ? `Primeros 12 meses: ${preview.count} ${noun.one}`
              : `Primeros 12 meses: ${preview.count} ${noun.many}`
            : preview.count === 1
              ? `Se creará ${preview.count} ${noun.one}`
              : `Se crearán ${preview.count} ${noun.many}`}
        </p>
      )}
      {startDate && (
        <RecurrenceDialog
          open={recurrence.customOpen}
          onOpenChange={recurrence.setCustomOpen}
          startDate={startDate}
          initial={rule}
          onSave={recurrence.saveCustom}
        />
      )}
    </div>
  )
}
