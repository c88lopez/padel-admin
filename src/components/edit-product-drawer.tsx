import { useEffect } from "react"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { ClubFields, ProductFields } from "@/components/product-form-fields"
import type { ProductFormInput } from "@/components/product-form-fields"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import {
  Drawer,
  DrawerClose,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import { Form } from "@/components/ui/form"
import { zodFormResolver } from "@/lib/form"
import { errorMessage } from "@/lib/errors"
import type { ClubProductRow } from "@/lib/inventory"
import { updateClubProduct, updateProduct } from "@/lib/inventory.functions"
import {
  clubFieldsSchema,
  clubPayload,
  moneyValue,
  parseOptionalMoney,
  productFieldsSchema,
  productPayload,
} from "@/lib/product-form"

const schema = productFieldsSchema.extend(clubFieldsSchema.shape)

function toValues(item: ClubProductRow): ProductFormInput {
  return {
    name: item.name,
    category: item.category,
    cost: moneyValue(item.cost),
    defaultPrice: moneyValue(item.defaultPrice),
    price: moneyValue(item.price),
    stock: item.stock,
    lowStockThreshold: item.lowStockThreshold,
  }
}

function sharedFieldsChanged(
  item: ClubProductRow,
  next: ReturnType<typeof productPayload>
) {
  return (
    next.name !== item.name ||
    next.category !== item.category ||
    next.cost !== item.cost ||
    next.price !== item.defaultPrice
  )
}

interface Props {
  item: ClubProductRow
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}

export function EditProductDrawer({
  item,
  open,
  onOpenChange,
  onSaved,
}: Props) {
  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const form = useForm<ProductFormInput>({
    resolver: zodFormResolver<ProductFormInput>(schema),
    defaultValues: toValues(item),
  })
  const typedDefault = useWatch({ control: form.control, name: "defaultPrice" })
  const category = useWatch({ control: form.control, name: "category" })

  useEffect(() => {
    if (open) {
      form.reset(toValues(item))
      reset()
    }
  }, [open, item, form, reset])

  function onSubmit(values: ProductFormInput) {
    const shared = productPayload(values)
    run({
      action: async () => {
        // Shared fields first: a rejected rename leaves the club's untouched.
        if (sharedFieldsChanged(item, shared))
          await updateProduct({ data: { id: item.productId, ...shared } })
        await updateClubProduct({
          data: { id: item.id, ...clubPayload(values) },
        })
      },
      onSuccess: () => {
        toast.success("Producto actualizado", {
          description: `${shared.name} se ha guardado correctamente.`,
        })
        onSaved?.()
        schedule(() => onOpenChange(false), 900)
      },
      onError: (error) => {
        toast.error("Algo salió mal", {
          description: errorMessage(
            error,
            "No se pudo guardar el producto. Inténtalo de nuevo."
          ),
        })
      },
    })
  }

  return (
    <Drawer direction="right" open={open} onOpenChange={onOpenChange}>
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>Editar producto</DrawerTitle>
        </DrawerHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2"
          >
            <section className="flex flex-col gap-4">
              <h3 className="text-sm font-medium">Este club</h3>
              <ClubFields
                control={form.control}
                defaultPrice={parseOptionalMoney(typedDefault)}
              />
            </section>

            <section className="flex flex-col gap-4">
              <h3 className="text-sm font-medium">Producto (compartido)</h3>
              <p className="text-sm text-muted-foreground">
                Los cambios se aplican a todos los clubes de la organización que
                lo usan.
              </p>
              <ProductFields control={form.control} category={category} />
            </section>

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label="Guardar cambios"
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
