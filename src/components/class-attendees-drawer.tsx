import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { IconLoader2, IconTrash } from "@tabler/icons-react"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CustomerSelectItems } from "@/components/customer-select-items"
import {
  addClassAttendee,
  listClassAttendees,
  removeClassAttendee,
} from "@/lib/classes.functions"
import type { AttendeeRecord } from "@/lib/classes.functions"
import { listCustomers } from "@/lib/customers.functions"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import { errorMessage } from "@/lib/errors"
import { fullDateLabel } from "@/lib/recurrence"

interface Props {
  classId: string
  capacity: number | null
  // A series' class can sign customers up to its following classes too.
  inSeries?: boolean
  // Opened from a series' row: adding and removing always apply to this
  // class (the series' next, on this date) and every later one.
  wholeSeriesFrom?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  // On close, when anyone was added or removed, so the list's counts
  // refresh. Not while open: reloading the page can remount the row that
  // owns this drawer and close it mid-use.
  onChanged?: () => void
}

/** Who's signed up to a class: add customers up to its capacity, or remove. */
export function ClassAttendeesDrawer({
  classId,
  capacity,
  inSeries = false,
  wholeSeriesFrom,
  open,
  onOpenChange,
  onChanged,
}: Props) {
  const [attendees, setAttendees] = useState<AttendeeRecord[]>([])
  // null until loaded: the picker waits for them, so its options don't
  // appear (and shift) under a click.
  const [customers, setCustomers] = useState<
    { id: string; fullName: string; hasAccount: boolean }[] | null
  >(null)
  const [selected, setSelected] = useState("")
  // The customer id being removed, so its row shows a spinner.
  const [removing, setRemoving] = useState<string | null>(null)
  const adding = useSubmitLifecycle()
  const busy = removing !== null || adding.isBusy
  const [followingChecked, setFollowing] = useState(false)
  const following = wholeSeriesFrom !== undefined || followingChecked
  const changed = useRef(false)

  function handleOpenChange(next: boolean) {
    if (!next && changed.current) {
      changed.current = false
      onChanged?.()
    }
    onOpenChange(next)
  }

  const load = useCallback(async () => {
    setAttendees(await listClassAttendees({ data: { classId } }))
  }, [classId])

  useEffect(() => {
    if (!open) return
    adding.reset()
    setSelected("")
    setFollowing(false)
    setCustomers(null)
    void load()
    void listCustomers().then((rows) =>
      setCustomers(
        rows.map((p) => ({
          id: p.id,
          fullName: p.fullName,
          hasAccount: p.hasAccount,
        }))
      )
    )
  }, [open, load, adding.reset])

  // For the whole series a full class is skipped, and later ones may have
  // room, so the picker stays.
  const full =
    wholeSeriesFrom === undefined &&
    capacity !== null &&
    attendees.length >= capacity
  const choices = (customers ?? []).filter(
    (p) => !attendees.some((a) => a.customerId === p.id)
  )

  function announceAdded(
    name: string,
    { classes, full: fullDates }: { classes: number; full: string[] }
  ) {
    if (!following) {
      toast.success(`${name} inscripto`)
      return
    }
    const message =
      classes === 1
        ? `${name} inscripto en ${classes} clase`
        : `${name} inscripto en ${classes} clases`
    if (fullDates.length === 0) {
      toast.success(message)
      return
    }
    // Signed up to the rest; say which dates were full.
    toast.warning(message, {
      description: `Completas, sin inscribir: ${fullDates.map((d) => fullDateLabel(d)).join(", ")}`,
    })
  }

  function add() {
    const name = choices.find((p) => p.id === selected)?.fullName ?? ""
    let result = { classes: 1, full: [] as string[] }
    adding.run({
      action: async () => {
        result = await addClassAttendee({
          data: { classId, customerId: selected, following },
        })
        changed.current = true
        await load()
      },
      onSuccess: () => {
        announceAdded(name, result)
        // Let the finished bar show before the button is ready again.
        adding.schedule(() => {
          adding.reset()
          setSelected("")
        }, 900)
      },
      onError: (err) => {
        toast.error(errorMessage(err, "Algo salió mal"))
        adding.reset()
        void load()
      },
    })
  }

  async function remove(attendee: AttendeeRecord) {
    setRemoving(attendee.customerId)
    try {
      await removeClassAttendee({
        data: { classId, customerId: attendee.customerId, following },
      })
      toast.success(
        following
          ? `${attendee.fullName} quitado de esta clase y las siguientes`
          : `Se quitó a ${attendee.fullName}`
      )
      changed.current = true
    } catch (err) {
      toast.error(errorMessage(err, "Algo salió mal"))
    } finally {
      await load()
      setRemoving(null)
    }
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={handleOpenChange}>
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>
            {wholeSeriesFrom ? "Inscriptos de la serie" : "Inscriptos"}
          </DrawerTitle>
          <DrawerDescription>
            {wholeSeriesFrom
              ? `Se inscriben o se quitan en todas las clases desde el ${fullDateLabel(wholeSeriesFrom)}. Esa clase: `
              : ""}
            {capacity === null
              ? `${attendees.length} inscriptos, sin límite`
              : `${attendees.length} de ${capacity} plazas ocupadas`}
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2">
          {attendees.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Todavía no hay nadie inscripto.
            </p>
          ) : (
            <ul className="flex flex-col divide-y rounded-md border">
              {attendees.map((a) => (
                <li
                  key={a.customerId}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  {a.fullName}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:text-destructive"
                    disabled={busy}
                    onClick={() => void remove(a)}
                    aria-label={`Quitar a ${a.fullName}`}
                  >
                    {removing === a.customerId ? (
                      <IconLoader2 className="size-4 animate-spin" />
                    ) : (
                      <IconTrash className="size-4" />
                    )}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {full ? (
            <p className="text-sm text-muted-foreground">
              Esta clase está completa.
            </p>
          ) : customers === null ? null : (
            <div className="flex gap-2">
              <Select value={selected} onValueChange={setSelected}>
                <SelectTrigger className="flex-1" aria-label="Elige un cliente">
                  <SelectValue placeholder="Elige un cliente" />
                </SelectTrigger>
                <SelectContent>
                  <CustomerSelectItems customers={choices} />
                </SelectContent>
              </Select>
              <DrawerSubmitButton
                status={adding.status}
                progress={adding.progress}
                label="Agregar"
                savingLabel="Agregando…"
                successLabel="Agregado"
                onClick={add}
                disabled={!selected || removing !== null}
              />
            </div>
          )}

          {/* Applies to adding and removing alike. */}
          {inSeries && wholeSeriesFrom === undefined && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="attendees-following"
                checked={followingChecked}
                disabled={busy}
                onCheckedChange={(checked) => setFollowing(checked === true)}
              />
              <Label htmlFor="attendees-following" className="font-normal">
                También todas las clases siguientes de la serie
              </Label>
            </div>
          )}
        </div>

        <DrawerFooter>
          <DrawerClose asChild>
            <Button variant="outline">Cerrar</Button>
          </DrawerClose>
        </DrawerFooter>
      </SideDrawerContent>
    </Drawer>
  )
}
