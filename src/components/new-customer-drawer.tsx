import { useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { zodFormResolver } from "@/lib/form"
import { z } from "zod"
import { format } from "date-fns"
import { toast } from "sonner"
import { BirthDatePicker } from "@/components/birth-date-picker"
import { Button } from "@/components/ui/button"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import {
  addCustomerToActivityList,
  createCustomer,
  updateCustomer,
} from "@/lib/customers.functions"
import { appErrorPayload, errorMessage } from "@/lib/errors"
import { hasPhoneDigits } from "@/lib/person-keys"
import { activityDisplayName } from "@/lib/activities/templates"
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
import { levelsFor, NO_LEVELS } from "@/lib/activities/levels"
import type { CustomerView } from "@/hooks/use-customer-view"
import { CONSENT_LABELS, WHATSAPP_CONSENTS } from "@/lib/communications"
import type { WhatsappConsent } from "@/lib/communications"

function makeSchema(hasLevels: boolean) {
  return z.object({
    fullName: z.string().min(1, "El nombre completo es obligatorio"),
    email: z.string().email("Correo electrónico no válido"),
    phone: z
      .string()
      .min(1, "El teléfono es obligatorio")
      .refine(hasPhoneDigits, "El teléfono tiene que tener números"),
    birthDate: z.date().optional(),
    gender: z.enum(["Male", "Female"], {
      error: "El género es obligatorio",
    }),
    category: hasLevels
      ? z.string().min(1, "La categoría es obligatoria")
      : z.string(),
    whatsappConsent: z.enum(WHATSAPP_CONSENTS),
  })
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>
type FormInput = Omit<FormValues, "gender"> & {
  gender?: "Male" | "Female"
}

export interface CustomerData {
  fullName: string
  email: string
  phone: string
  birthDate?: Date
  gender: "Male" | "Female"
  category: string
  whatsappConsent?: WhatsappConsent
}

interface Props {
  // The activity whose customer this is: its words, and its levels (the
  // category picker is shown only when it has levels).
  view: CustomerView
  trigger?: React.ReactNode
  customer?: CustomerData & { id?: string }
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSaved?: () => void
  // The organization uses WhatsApp communications: show the phone's consent.
  showWhatsappConsent?: boolean
  // A new customer's name and phone, known already (from a conversation).
  prefill?: Pick<CustomerData, "fullName" | "phone">
}

function toValues(
  customer?: CustomerData,
  prefill?: Props["prefill"]
): FormInput {
  if (!customer && prefill) return { ...toValues(), ...prefill }
  return customer
    ? { ...customer, whatsappConsent: customer.whatsappConsent ?? "unknown" }
    : {
        fullName: "",
        email: "",
        phone: "",
        birthDate: undefined,
        gender: undefined,
        category: "",
        whatsappConsent: "unknown",
      }
}

export function NewCustomerDrawer({
  view,
  trigger,
  customer,
  showWhatsappConsent = false,
  prefill,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onSaved,
}: Props) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = controlledOnOpenChange ?? setInternalOpen
  const isEditing = !!customer
  // The organization's customer with this name and phone, when they exist but
  // aren't in this activity yet: the form offers to add them instead.
  const [existingId, setExistingId] = useState<string | null>(null)
  const activityName = activityDisplayName(view.activity)

  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const { levelScale } = view
  const hasLevels = levelScale !== NO_LEVELS
  const schema = useMemo(() => makeSchema(hasLevels), [hasLevels])

  const form = useForm<FormInput>({
    resolver: zodFormResolver<FormInput>(schema),
    defaultValues: toValues(customer, prefill),
  })

  useEffect(() => {
    if (open) {
      form.reset(toValues(customer, prefill))
      reset()
      setExistingId(null)
    }
  }, [open, customer, form, reset])

  const gender = form.watch("gender")
  // Listed from the least to the most advanced level.
  const categories = useMemo(
    () => [...levelsFor(levelScale, gender)].reverse(),
    [levelScale, gender]
  )

  function onSubmit(values: FormInput) {
    setExistingId(null)
    const payload = {
      fullName: values.fullName,
      email: values.email,
      phone: values.phone,
      birthDate: values.birthDate
        ? format(values.birthDate, "yyyy-MM-dd")
        : null,
      gender: values.gender as "Male" | "Female",
      category: hasLevels ? values.category : null,
      activityId: view.activity.id,
      // Sent only when changed: saving it records who changed it and when.
      whatsappConsent:
        showWhatsappConsent &&
        values.whatsappConsent !== (customer?.whatsappConsent ?? "unknown")
          ? values.whatsappConsent
          : undefined,
    }
    run({
      action: () =>
        customer?.id
          ? updateCustomer({ data: { id: customer.id, ...payload } })
          : createCustomer({ data: payload }),
      onSuccess: () => {
        toast.success(isEditing ? view.text("updated") : view.text("created"), {
          description: `${values.fullName} se ha guardado correctamente.`,
        })
        onSaved?.()
        schedule(() => setOpen(false), 900)
      },
      onError: (err) => {
        const failure = appErrorPayload(err)
        const customerId = failure?.params?.customerId
        if (
          failure?.code === "errors.customer.existsOutsideActivity" &&
          typeof customerId === "string"
        ) {
          setExistingId(customerId)
          return
        }
        toast.error("Algo salió mal", {
          description: errorMessage(
            err,
            "No se pudo guardar el cliente. Inténtalo de nuevo."
          ),
        })
      },
    })
  }

  function addExisting() {
    if (!existingId) return
    const values = form.getValues()
    run({
      action: () =>
        addCustomerToActivityList({
          data: {
            id: existingId,
            activityId: view.activity.id,
            category: hasLevels ? values.category : null,
          },
        }),
      onSuccess: () => {
        toast.success(`Añadido a ${activityName}`, {
          description: `${values.fullName} ya está en la lista.`,
        })
        onSaved?.()
        schedule(() => setOpen(false), 900)
      },
      onError: (err) => {
        toast.error("Algo salió mal", {
          description: errorMessage(
            err,
            "No se pudo añadir el cliente. Inténtalo de nuevo."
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
            {isEditing ? view.text("titleEdit") : view.text("newButton")}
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
              name="fullName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre completo</FormLabel>
                  <FormControl>
                    <Input placeholder="Nombre completo" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Correo electrónico</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="nombre@email.com"
                      {...field}
                    />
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
                    <Input
                      type="tel"
                      placeholder="+54 9 11 5000 0000"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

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

            <FormField
              control={form.control}
              name="gender"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Género</FormLabel>
                  <Select
                    onValueChange={(val) => {
                      field.onChange(val)
                      form.setValue("category", "")
                    }}
                    value={field.value}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona el género" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="Male">Masculino</SelectItem>
                      <SelectItem value="Female">Femenino</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {hasLevels && (
              <FormField
                control={form.control}
                name="category"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Categoría</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                      disabled={!gender}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue
                            placeholder={
                              gender
                                ? "Selecciona la categoría"
                                : "Selecciona el género primero"
                            }
                          />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {categories.map((cat) => (
                          <SelectItem key={cat} value={cat}>
                            {cat}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {showWhatsappConsent && (
              <FormField
                control={form.control}
                name="whatsappConsent"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Promociones por WhatsApp</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {WHATSAPP_CONSENTS.map((consent) => (
                          <SelectItem key={consent} value={consent}>
                            {CONSENT_LABELS[consent]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-sm text-muted-foreground">
                      Aplica a todos los clientes con este teléfono. Dado de
                      baja tampoco recibe recordatorios.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {existingId && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-2xl border p-3 text-sm"
              >
                <p>
                  Ya existe un cliente con ese nombre y teléfono en otro club o
                  actividad. ¿Quieres añadirlo a {activityName}?
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={addExisting}
                  disabled={status === "submitting"}
                >
                  Añadir a {activityName}
                </Button>
              </div>
            )}

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={isEditing ? "Guardar cambios" : view.text("submitNew")}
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
