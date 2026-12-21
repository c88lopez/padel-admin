import { useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { zodFormResolver } from "@/lib/form"
import { z } from "zod"
import { format } from "date-fns"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { BirthDatePicker } from "@/components/birth-date-picker"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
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
import { Switch } from "@/components/ui/switch"
import {
  createCoach,
  updateCoach,
  updateOwnCoach,
} from "@/lib/coaches.functions"
import type { ActivityRecord } from "@/lib/activities.functions"
import {
  activityDisplayName,
  activityProvides,
} from "@/lib/activities/templates"
import { errorMessage } from "@/lib/errors"
import { hasPhoneDigits } from "@/lib/person-keys"

// `pickActivities`: the club has several activities with classes, so the
// coach's must be chosen (with one, it's given automatically). They're stored
// by template (`padel`, `pilates`), the same in every club.
function makeSchema(pickActivities: boolean) {
  return z.object({
    name: z.string().min(1, "El nombre es obligatorio"),
    phone: z
      .string()
      .min(1, "El teléfono es obligatorio")
      .refine(hasPhoneDigits, "El teléfono tiene que tener números."),
    birthDate: z.date().optional(),
    templateKeys: pickActivities
      ? z
          .array(z.string())
          .min(1, "Elige al menos una actividad que enseñe este entrenador.")
      : z.array(z.string()),
  })
}

type FormInput = z.infer<ReturnType<typeof makeSchema>>

export interface CoachData {
  name: string
  phone: string
  birthDate?: Date
  templateKeys: string[]
}

interface Props {
  trigger?: React.ReactNode
  coach?: CoachData & { id?: string }
  activities: ActivityRecord[]
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSaved?: () => void
  // A Coach editing its own coach: its details only, not what it teaches.
  own?: boolean
}

export function NewCoachDrawer({
  trigger,
  coach,
  activities,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onSaved,
  own = false,
}: Props) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = controlledOnOpenChange ?? setInternalOpen
  const isEditing = !!coach

  // Activities with classes, the ones a coach can be given.
  const teachable = activities.filter((a) => activityProvides(a, "sessions"))
  const pickActivities = !own && teachable.length > 1

  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const schema = useMemo(() => makeSchema(pickActivities), [pickActivities])

  const initialValues = useMemo<FormInput>(
    () => coach ?? { name: "", phone: "", templateKeys: [] },
    [coach]
  )
  const form = useForm<FormInput>({
    resolver: zodFormResolver<FormInput>(schema),
    defaultValues: initialValues,
  })

  useEffect(() => {
    if (open) {
      form.reset(initialValues)
      reset()
    }
  }, [open, initialValues, form, reset])

  function onSubmit(values: FormInput) {
    const payload = {
      name: values.name,
      phone: values.phone,
      birthDate: values.birthDate
        ? format(values.birthDate, "yyyy-MM-dd")
        : null,
      // Only sent when chosen; otherwise the server gives a new coach the
      // club's only activity with classes and leaves an edited one's alone.
      // Templates this club doesn't run stay on the server.
      ...(pickActivities && {
        templateKeys: values.templateKeys.filter((key) =>
          teachable.some((a) => a.templateKey === key)
        ),
      }),
    }
    run({
      action: () =>
        own
          ? updateOwnCoach({ data: payload })
          : coach?.id
            ? updateCoach({ data: { id: coach.id, ...payload } })
            : createCoach({ data: payload }),
      onSuccess: () => {
        toast.success(
          isEditing ? "Entrenador actualizado" : "Entrenador creado",
          {
            description: `${values.name} se ha guardado correctamente.`,
          }
        )
        onSaved?.()
        schedule(() => setOpen(false), 900)
      },
      onError: (err) => {
        toast.error("Algo salió mal", {
          description: errorMessage(
            err,
            "No se pudo guardar el entrenador. Inténtalo de nuevo."
          ),
        })
      },
    })
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={setOpen}>
      {trigger && <DrawerTrigger asChild>{trigger}</DrawerTrigger>}
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>
            {isEditing ? "Editar entrenador" : "Nuevo entrenador"}
          </DrawerTitle>
        </DrawerHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2"
          >
            {isEditing && (
              <p className="text-sm text-muted-foreground">
                Los cambios se aplican en todos los clubes de la organización.
              </p>
            )}

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre completo</FormLabel>
                  <FormControl>
                    <Input placeholder="p. ej. Marcos Delgado" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Teléfono</FormLabel>
                  <FormControl>
                    <Input placeholder="+54 9 11 5000 0000" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {pickActivities && (
              <FormField
                control={form.control}
                name="templateKeys"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Enseña</FormLabel>
                    <div className="flex flex-col gap-2 rounded-md border p-3">
                      {teachable.map((a) => {
                        const checked = field.value.includes(a.templateKey)
                        const name = activityDisplayName(a)
                        return (
                          <label
                            key={a.id}
                            className="flex items-center justify-between gap-3 text-sm"
                          >
                            {name}
                            <Switch
                              checked={checked}
                              aria-label={name}
                              onCheckedChange={(on) =>
                                field.onChange(
                                  on
                                    ? [...field.value, a.templateKey]
                                    : field.value.filter(
                                        (key) => key !== a.templateKey
                                      )
                                )
                              }
                            />
                          </label>
                        )
                      })}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="birthDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fecha de nacimiento (opcional)</FormLabel>
                  <BirthDatePicker
                    value={field.value}
                    onChange={field.onChange}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={isEditing ? "Guardar cambios" : "Agregar entrenador"}
              />
              <DrawerClose asChild>
                <Button variant="outline" disabled={status === "submitting"}>
                  Cancelar
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </form>
        </Form>
      </SideDrawerContent>
    </Drawer>
  )
}
