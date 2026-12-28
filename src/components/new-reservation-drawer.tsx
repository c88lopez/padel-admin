import { useEffect, useId, useMemo, useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { zodFormResolver } from "@/lib/form"
import { z } from "zod"
import { format } from "date-fns"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { FormDateField, beforeToday } from "@/components/form-date-field"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import { useRecurrence } from "@/hooks/use-recurrence"
import { RepeatField } from "@/components/repeat-field"
import { SeriesConflictsAlert } from "@/components/series-conflicts-alert"
import { SeriesRemovalsDialog } from "@/components/series-removals-dialog"
import { SeriesScopeDialog } from "@/components/series-scope-dialog"
import {
  createReservation,
  createReservationSeries,
  updateReservation,
  updateReservationSeries,
} from "@/lib/reservations.functions"
import type { PaymentStatus } from "@/lib/reservations"
import type { RecurrenceRule } from "@/lib/recurrence"
import type { SeriesScope } from "@/lib/series"
import type { SpaceRecord } from "@/lib/spaces.functions"
import { spaceDisplayName, spaceNoun } from "@/lib/activities/spaces"
import type { ActivityRecord } from "@/lib/activities.functions"
import { bookingDurations } from "@/lib/activities/config"
import { durationLabel } from "@/lib/duration-label"
import {
  Drawer,
  DrawerClose,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { appErrorPayload, errorMessage } from "@/lib/errors"
import { listCustomers } from "@/lib/customers.functions"
import { splitByAccount } from "@/lib/customers"

function makeSchema() {
  return z.object({
    customerName: z.string().min(1, "El jugador es obligatorio"),
    spaceId: z.string().min(1, "El espacio es obligatorio"),
    date: z.date({ error: "La fecha es obligatoria" }),
    time: z.string().min(1, "La hora es obligatoria"),
    duration: z.string().min(1, "La duración es obligatoria"),
    paymentStatus: z.string().min(1, "El estado de pago es obligatorio"),
  })
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>
type FormInput = Omit<FormValues, "date"> & { date?: Date }

export interface ReservationData {
  customerName: string
  spaceId: string
  date: Date
  time: string
  duration: string
  paymentStatus: string
}

// Why a series was refused on some dates, which the drawer offers to skip.
type Refusal = "taken" | "closed"

interface Props {
  trigger?: React.ReactNode
  reservation?: ReservationData & {
    id?: string
    // The series the booking belongs to; null for a one-off booking.
    series?: { id: string; rule: RecurrenceRule } | null
  }
  // Editing a series' booking for these bookings, without asking which.
  seriesScope?: SeriesScope
  courts: SpaceRecord[]
  // The club's activities; booking lengths come from the court's activity.
  activities: ActivityRecord[]
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSaved?: () => void
  // Shown under the form's fields: the booking's confirmation.
  details?: React.ReactNode
}

export function NewReservationDrawer({
  trigger,
  reservation,
  seriesScope,
  courts: allCourts,
  activities,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onSaved,
  details,
}: Props) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = controlledOnOpenChange ?? setInternalOpen
  const isEditing = !!reservation

  // Show active courts, plus the reservation's current court even if it's since
  // been deactivated (so editing an old booking still displays its court).
  const courts = allCourts.filter(
    (c) => c.active || c.id === reservation?.spaceId
  )

  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  // Editing a series' booking: the scope chosen on save, the form values
  // waiting for it, and the removals the server asks to confirm.
  const [scopeOpen, setScopeOpen] = useState(false)
  const [scope, setScope] = useState<SeriesScope>("this")
  const [pending, setPending] = useState<FormInput | null>(null)
  const [removals, setRemovals] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<Refusal>("taken")
  const schema = useMemo(() => makeSchema(), [])
  // Names to suggest in the customer field, Players with a login first. The
  // booking keeps the typed name either way.
  const [suggestions, setSuggestions] = useState<
    { id: string; fullName: string; hasAccount: boolean }[]
  >([])
  const suggestionsId = useId()

  const initialValues = useMemo(
    () =>
      reservation ?? {
        customerName: "",
        spaceId: "",
        time: "",
        duration: "",
        paymentStatus: "",
      },
    [reservation]
  )
  const form = useForm<FormInput>({
    resolver: zodFormResolver<FormInput>(schema),
    defaultValues: initialValues,
  })

  const spaceId = form.watch("spaceId")
  const durations = useMemo(
    () =>
      bookingDurations(
        activities,
        allCourts.find((c) => c.id === spaceId)?.activityId,
        reservation ? Number(reservation.duration) : undefined
      ),
    [activities, allCourts, spaceId, reservation]
  )

  const pickedDate = form.watch("date")
  const startDate = pickedDate ? format(pickedDate, "yyyy-MM-dd") : null
  const recurrenceItem = useMemo(
    () =>
      reservation && {
        date: format(reservation.date, "yyyy-MM-dd"),
        series: reservation.series,
      },
    [reservation]
  )
  const recurrence = useRecurrence(recurrenceItem, startDate)
  const { series, rule, setConflicts } = recurrence
  const resetRecurrence = recurrence.reset
  // New series start unpaid; a series' booking keeps its own payment, which
  // the whole series' edit (from its row) doesn't have.
  const showPayment = isEditing ? seriesScope !== "all" : !rule
  // A hidden payment still has to pass the form's check.
  useEffect(() => {
    if (!showPayment && !form.getValues("paymentStatus")) {
      form.setValue("paymentStatus", "unpaid")
    }
  }, [showPayment, form])

  // Resets when the drawer opens, not when the page reloads its data while
  // it's open (saving does that): a reset then would cancel the scheduled
  // close and empty the form.
  const wasOpen = useRef(false)
  useEffect(() => {
    const opening = open && !wasOpen.current
    wasOpen.current = open
    if (opening) {
      form.reset(initialValues)
      reset()
      resetRecurrence()
      setPending(null)
      setRemovals(null)
      void listCustomers()
        .then((rows) => {
          const { players, others } = splitByAccount(rows)
          setSuggestions([...players, ...others])
        })
        .catch(() => setSuggestions([]))
    }
  }, [open, initialValues, form, reset, resetRecurrence])

  // A series' booking asks which bookings the change is for first, unless
  // only its payment changed, which is its own.
  function onSubmit(values: FormInput) {
    if (series && rule && seriesScope) {
      // Kept for confirming removals, which saves again with it.
      setScope(seriesScope)
      save(values, { saveScope: seriesScope })
      return
    }
    if (series && rule && !onlyPaymentChanged(values)) {
      setPending(values)
      setScopeOpen(true)
      return
    }
    save(values, { saveScope: "this" })
  }

  function onlyPaymentChanged(values: FormInput): boolean {
    if (!reservation || recurrence.repeatChanged) return false
    const { paymentStatus: _was, ...before } = reservation
    return (
      before.customerName === values.customerName &&
      before.spaceId === values.spaceId &&
      before.time === values.time &&
      before.duration === values.duration &&
      startDate === format(before.date, "yyyy-MM-dd")
    )
  }

  function save(
    values: FormInput,
    {
      seriesRule = rule,
      saveScope = scope,
      confirmed = false,
    }: {
      seriesRule?: RecurrenceRule | null
      saveScope?: SeriesScope
      confirmed?: boolean
    }
  ) {
    const fields = {
      spaceId: values.spaceId,
      customerName: values.customerName,
      startTime: values.time,
      durationMinutes: Number(values.duration),
    }
    const date = format(values.date as Date, "yyyy-MM-dd")
    const paymentStatus = (values.paymentStatus || "unpaid") as PaymentStatus
    setConflicts([])
    // Set when the server wants removals confirmed instead of saving.
    let toConfirm: string | null = null
    run({
      action: async () => {
        if (!reservation?.id) {
          return seriesRule
            ? createReservationSeries({ data: { ...fields, rule: seriesRule } })
            : createReservation({ data: { ...fields, date, paymentStatus } })
        }
        if (!series || !seriesRule || saveScope === "this") {
          return updateReservation({
            data: { id: reservation.id, ...fields, date, paymentStatus },
          })
        }
        const result = await updateReservationSeries({
          data: {
            id: reservation.id,
            scope: saveScope,
            ...fields,
            date,
            rule: seriesRule,
            confirmed,
            paymentStatus: showPayment ? paymentStatus : undefined,
          },
        })
        if (!result.saved) {
          const paid = result.removedPaid
          toConfirm = `Se eliminarán las reservas que no encajan con la nueva repetición: ${result.removedReservations}${
            paid > 0 ? `, ${paid} con pago registrado` : ""
          }.`
        }
      },
      onSuccess: () => {
        if (toConfirm) {
          reset()
          setPending(values)
          setRemovals(toConfirm)
          return
        }
        toast.success(
          isEditing
            ? "Reserva actualizada"
            : seriesRule
              ? "Reserva recurrente creada"
              : "Reserva creada",
          {
            description: `La reserva para ${values.customerName} se ha guardado.`,
          }
        )
        onSaved?.()
        schedule(() => setOpen(false), 900)
      },
      onError: (error) => {
        // The series can't have some dates: offer to skip them.
        const refused = appErrorPayload(error)
        const reason: Refusal | null = refused?.code.startsWith(
          "errors.reservation.seriesConflicts"
        )
          ? "taken"
          : refused?.code.startsWith("errors.reservation.seriesClosed")
            ? "closed"
            : null
        if (reason && typeof refused?.params?.all === "string") {
          setRefusal(reason)
          setConflicts(refused.params.all.split(","))
          return
        }
        toast.error("No se pudo guardar la reserva", {
          description: errorMessage(
            error,
            "No se pudo guardar la reserva. Inténtalo de nuevo."
          ),
        })
      },
    })
  }

  // Resends the series with the refused dates left out.
  function skipConflicts() {
    const seriesRule = recurrence.skipConflicts()
    if (!seriesRule) return
    void form.handleSubmit((values) => save(values, { seriesRule }))()
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={setOpen}>
      {trigger && <DrawerTrigger asChild>{trigger}</DrawerTrigger>}
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>
            {seriesScope === "all"
              ? "Editar serie"
              : isEditing
                ? "Editar reserva"
                : "Nueva reserva"}
          </DrawerTitle>
        </DrawerHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2"
          >
            <FormField
              control={form.control}
              name="customerName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Jugador</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Nombre completo"
                      list={suggestionsId}
                      autoComplete="off"
                      {...field}
                    />
                  </FormControl>
                  <datalist id={suggestionsId}>
                    {suggestions.map((c) => (
                      <option
                        key={c.id}
                        value={c.fullName}
                        label={c.hasAccount ? "Jugador con usuario" : undefined}
                      />
                    ))}
                  </datalist>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="spaceId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{spaceNoun(courts)}</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona un espacio" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {courts.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {spaceDisplayName(c)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormDateField
              control={form.control}
              name="date"
              label={rule && !isEditing ? "Empieza" : "Fecha"}
              disabledDates={beforeToday}
            />

            {/* Repeating applies to new bookings; a series' own bookings are
                edited with their scope choice. */}
            {(!isEditing || series) && (
              <RepeatField
                recurrence={recurrence}
                startDate={startDate}
                kind="reservation"
              />
            )}

            <FormField
              control={form.control}
              name="time"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Hora de inicio</FormLabel>
                  <FormControl>
                    <Input type="time" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="duration"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Duración</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona la duración" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {durations.map((minutes) => (
                        <SelectItem key={minutes} value={String(minutes)}>
                          {durationLabel(minutes)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {showPayment ? (
              <FormField
                control={form.control}
                name="paymentStatus"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Pago</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecciona el estado de pago" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="paid">Pagado</SelectItem>
                        <SelectItem value="partial">Pago parcial</SelectItem>
                        <SelectItem value="unpaid">Sin pagar</SelectItem>
                      </SelectContent>
                    </Select>
                    {series && (
                      <p className="text-sm text-muted-foreground">
                        El pago es de cada fecha: cambia solo en esta.
                      </p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              !isEditing && (
                <p className="text-sm text-muted-foreground">
                  Cada fecha empieza sin pagar.
                </p>
              )
            )}

            {details}

            {recurrence.conflicts.length > 0 && (
              <SeriesConflictsAlert
                dates={recurrence.conflicts}
                reason={refusal}
                disabled={status === "submitting"}
                onSkip={skipConflicts}
              />
            )}

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={isEditing ? "Guardar cambios" : "Crear reserva"}
              />
              <DrawerClose asChild>
                <Button variant="outline" disabled={status === "submitting"}>
                  Cancelar
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </form>
        </Form>
        {series && (
          <SeriesScopeDialog
            kind="reservation"
            open={scopeOpen}
            onOpenChange={setScopeOpen}
            title="Editar reserva recurrente"
            actionLabel="Aceptar"
            allowThis={!recurrence.repeatChanged}
            onConfirm={(chosen) => {
              setScope(chosen)
              if (pending) save(pending, { saveScope: chosen })
            }}
          />
        )}
        <SeriesRemovalsDialog
          kind="reservation"
          removals={removals}
          onCancel={() => setRemovals(null)}
          onConfirm={() => {
            setRemovals(null)
            if (pending) save(pending, { confirmed: true })
          }}
        />
      </SideDrawerContent>
    </Drawer>
  )
}
