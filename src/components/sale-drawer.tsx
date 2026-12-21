import { useEffect, useMemo, useState } from "react"
import { useForm, useFieldArray, useWatch } from "react-hook-form"
import { zodFormResolver } from "@/lib/form"
import { z } from "zod"
import { format, parseISO } from "date-fns"
import { toast } from "sonner"
import { IconPlus, IconTrash } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { FormDateField } from "@/components/form-date-field"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatCurrency } from "@/lib/app-settings"
import { createSale, updateSale } from "@/lib/sales.functions"
import type { SaleRecord } from "@/lib/sales.functions"
import { errorMessage } from "@/lib/errors"
import type { ClubProductRow } from "@/lib/inventory"

function makeSchema() {
  const lineItemSchema = z.object({
    clubProductId: z.string().min(1, "El artículo es obligatorio"),
    quantity: z.coerce.number().int().positive("Debe ser al menos 1"),
  })

  return z.object({
    date: z.date({ error: "La fecha es obligatoria" }),
    items: z.array(lineItemSchema).min(1, "Agrega al menos un artículo"),
  })
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>
type FormInput = Omit<FormValues, "date"> & { date?: Date }

const EMPTY_LINE = { clubProductId: "", quantity: 1 }

interface Props {
  products: ClubProductRow[]
  // Absent to record a new sale.
  sale?: SaleRecord
  // Opens the drawer when uncontrolled (a new sale's button).
  trigger?: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSaved?: () => void
}

function formValues(sale?: SaleRecord): FormInput {
  if (!sale) return { date: new Date(), items: [{ ...EMPTY_LINE }] }
  return {
    date: parseISO(sale.date),
    items: sale.items.map((i) => ({
      clubProductId: i.clubProductId ?? "",
      quantity: i.quantity,
    })),
  }
}

export function SaleDrawer({
  products,
  sale,
  trigger,
  open: controlledOpen,
  onOpenChange,
  onSaved,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = onOpenChange ?? setUncontrolledOpen

  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const schema = useMemo(() => makeSchema(), [])

  const form = useForm<FormInput>({
    resolver: zodFormResolver<FormInput>(schema),
    defaultValues: formValues(sale),
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  })
  const lines = useWatch({ control: form.control, name: "items" })
  // What the sale already has: its products keep the price they were sold
  // at, and its quantities are back in stock while it's being edited.
  const sold = useMemo(() => {
    const byId = new Map<string, { unitPrice: number; quantity: number }>()
    for (const line of sale?.items ?? []) {
      if (!line.clubProductId) continue
      const prev = byId.get(line.clubProductId)
      byId.set(line.clubProductId, {
        unitPrice: line.unitPrice,
        quantity: (prev?.quantity ?? 0) + line.quantity,
      })
    }
    return byId
  }, [sale])
  const priceById = useMemo(
    () =>
      new Map(
        products.map((p) => [
          p.id,
          sold.get(p.id)?.unitPrice ?? p.effectivePrice,
        ])
      ),
    [products, sold]
  )
  const linePrice = (index: number) =>
    priceById.get(lines.at(index)?.clubProductId ?? "") ?? null
  const total = lines.reduce(
    (sum, l) =>
      sum + (priceById.get(l.clubProductId) ?? 0) * (Number(l.quantity) || 0),
    0
  )

  useEffect(() => {
    if (open) {
      form.reset(formValues(sale))
      reset()
    }
  }, [open, sale, form, reset])

  function onSubmit(values: FormInput) {
    const payload = {
      date: format(values.date as Date, "yyyy-MM-dd"),
      items: values.items.map((i) => ({
        clubProductId: i.clubProductId,
        quantity: i.quantity,
      })),
    }
    run({
      action: () =>
        sale
          ? updateSale({ data: { id: sale.id, ...payload } })
          : createSale({ data: payload }),
      onSuccess: () => {
        const count = values.items.length
        toast.success(sale ? "Venta actualizada" : "Venta registrada", {
          description:
            count === 1
              ? `${count} artículo guardado y stock actualizado.`
              : `${count} artículos guardados y stock actualizado.`,
        })
        onSaved?.()
        schedule(() => setOpen(false), 900)
      },
      onError: (error) => {
        toast.error("Algo salió mal", {
          description: errorMessage(
            error,
            "No se pudo guardar la venta. Inténtalo de nuevo."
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
          <DrawerTitle>{sale ? "Editar venta" : "Nueva venta"}</DrawerTitle>
        </DrawerHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2"
          >
            <FormDateField control={form.control} name="date" label="Fecha" />

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Artículos</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({ ...EMPTY_LINE })}
                >
                  <IconPlus className="size-3.5" />
                  {"Agregar artículo"}
                </Button>
              </div>

              {fields.map((fieldItem, index) => (
                <div
                  key={fieldItem.id}
                  className="flex flex-col gap-3 rounded-md border p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {`Artículo ${index + 1}`}
                    </span>
                    {fields.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-destructive hover:text-destructive"
                        onClick={() => remove(index)}
                      >
                        <IconTrash className="size-3.5" />
                      </Button>
                    )}
                  </div>

                  <FormField
                    control={form.control}
                    name={`items.${index}.clubProductId`}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Producto</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Selecciona un producto" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {products.map((product) => (
                              <SelectItem
                                key={product.id}
                                value={product.id}
                                disabled={priceById.get(product.id) == null}
                              >
                                {priceById.get(product.id) == null
                                  ? `${product.name} (sin precio)`
                                  : `${product.name} (${product.stock + (sold.get(product.id)?.quantity ?? 0)} en stock)`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <FormField
                      control={form.control}
                      name={`items.${index}.quantity`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Cant.</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              min="1"
                              placeholder="1"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="flex flex-col gap-2">
                      <span className="text-sm font-medium">
                        Precio unitario
                      </span>
                      <span
                        className="flex h-9 items-center text-sm"
                        data-testid={`line-${index}-price`}
                      >
                        {linePrice(index) == null
                          ? "—"
                          : formatCurrency(linePrice(index)!)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t pt-3 text-sm">
              <span className="font-medium">Total</span>
              <span className="font-medium" data-testid="sale-total">
                {formatCurrency(total)}
              </span>
            </div>

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={sale ? "Guardar cambios" : "Registrar venta"}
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
