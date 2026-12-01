import { useEffect, useMemo, useState } from "react"
import { useForm, useFieldArray, useWatch } from "react-hook-form"
import { zodFormResolver } from "@/lib/form"
import { z } from "zod"
import { format } from "date-fns"
import { toast } from "sonner"
import { IconCalendar, IconPlus, IconTrash } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { formatCurrency } from "@/lib/app-settings"
import { createSale } from "@/lib/sales.functions"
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
  trigger: React.ReactNode
  products: ClubProductRow[]
  onSaved?: () => void
}

export function NewSaleDrawer({ trigger, products, onSaved }: Props) {
  const [open, setOpen] = useState(false)

  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const schema = useMemo(() => makeSchema(), [])

  const form = useForm<FormInput>({
    resolver: zodFormResolver<FormInput>(schema),
    defaultValues: { items: [{ ...EMPTY_LINE }] },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  })
  const lines = useWatch({ control: form.control, name: "items" })
  const priceById = useMemo(
    () => new Map(products.map((p) => [p.id, p.effectivePrice])),
    [products]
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
      form.reset({ items: [{ ...EMPTY_LINE }] })
      reset()
    }
  }, [open, form, reset])

  function onSubmit(values: FormInput) {
    const payload = {
      date: format(values.date as Date, "yyyy-MM-dd"),
      items: values.items.map((i) => ({
        clubProductId: i.clubProductId,
        quantity: i.quantity,
      })),
    }
    run({
      action: () => createSale({ data: payload }),
      onSuccess: () => {
        const count = values.items.length
        toast.success("Venta registrada", {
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
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Nueva venta</DrawerTitle>
        </DrawerHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2"
          >
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fecha</FormLabel>
                  <Popover>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          variant="outline"
                          className={cn(
                            "w-full justify-start text-left font-normal",
                            !field.value && "text-muted-foreground"
                          )}
                        >
                          <IconCalendar className="mr-2 size-4" />
                          {field.value
                            ? format(field.value, "PPP")
                            : "Elige una fecha"}
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={field.value}
                        onSelect={field.onChange}
                      />
                    </PopoverContent>
                  </Popover>
                  <FormMessage />
                </FormItem>
              )}
            />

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
                                disabled={product.effectivePrice == null}
                              >
                                {product.effectivePrice == null
                                  ? `${product.name} (sin precio)`
                                  : `${product.name} (${product.stock} en stock)`}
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
                label="Registrar venta"
              />
              <DrawerClose asChild>
                <Button variant="outline" disabled={status === "submitting"}>
                  Cancelar
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </form>
        </Form>
      </DrawerContent>
    </Drawer>
  )
}
