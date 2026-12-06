import { useState } from "react"
import { IconDotsVertical } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

interface RowActionsProps {
  // Row-specific items shown before Edit, e.g. a class's attendees.
  extraItems?: { label: string; onClick: () => void }[]
  onEdit?: () => void
  onDuplicate?: () => void
  onDelete?: () => void
  deleteLabel?: string
  // Off when onDelete asks for confirmation itself (e.g. which classes of a
  // series to delete).
  confirmDelete?: boolean
  // What deleting does, in the confirmation (default: it can't be undone).
  deleteDescription?: string
}

export function RowActions({
  extraItems = [],
  onEdit,
  onDuplicate,
  onDelete,
  deleteLabel,
  confirmDelete = true,
  deleteDescription = "Esta acción no se puede deshacer.",
}: RowActionsProps) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const resolvedDeleteLabel = deleteLabel ?? "Eliminar"

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8">
            <IconDotsVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {extraItems.map((item) => (
            <DropdownMenuItem key={item.label} onClick={item.onClick}>
              {item.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onClick={onEdit}>Editar</DropdownMenuItem>
          <DropdownMenuItem onClick={onDuplicate}>Duplicar</DropdownMenuItem>
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() =>
                  confirmDelete ? setConfirmOpen(true) : onDelete()
                }
              >
                {resolvedDeleteLabel}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Estás seguro?</AlertDialogTitle>
            <AlertDialogDescription>{deleteDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="text-destructive-foreground bg-destructive hover:bg-destructive/90"
              onClick={() => {
                onDelete?.()
                setConfirmOpen(false)
              }}
            >
              {resolvedDeleteLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
