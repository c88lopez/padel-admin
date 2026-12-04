import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { SERIES_NOUNS } from "@/lib/series"
import type { SeriesKind } from "@/lib/series"

interface Props {
  kind: SeriesKind
  // Open while set: what a series edit would remove, in words.
  removals: string | null
  onCancel: () => void
  onConfirm: () => void
}

/** Asks before a series edit removes occurrences (and what hangs off them). */
export function SeriesRemovalsDialog({
  kind,
  removals,
  onCancel,
  onConfirm,
}: Props) {
  return (
    <AlertDialog
      open={!!removals}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{`¿Eliminar ${SERIES_NOUNS[kind].many}?`}</AlertDialogTitle>
          <AlertDialogDescription>{removals}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Eliminar y guardar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
