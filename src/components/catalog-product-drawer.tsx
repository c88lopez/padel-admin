import { useEffect } from "react"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DrawerSubmitButton } from "@/components/drawer-submit-button"
import { ProductFields } from "@/components/product-form-fields"
import type { ProductFormInput } from "@/components/product-form-fields"
import { useSubmitLifecycle } from "@/hooks/use-submit-lifecycle"
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import { Form } from "@/components/ui/form"
import { zodFormResolver } from "@/lib/form"
import { errorMessage } from "@/lib/errors"
import type { CatalogProductRow } from "@/lib/inventory"
import {
  createCatalogProduct,
  updateCatalogProduct,
} from "@/lib/catalog.functions"
import {
  moneyValue,
  productFieldsSchema,
  productPayload,
} from "@/lib/product-form"

// The form shares ProductFields with the stock drawers, so it holds their club
// fields too; only the catalog's are validated and sent.
function toValues(item?: CatalogProductRow): ProductFormInput {
  return {
    name: item?.name ?? "",
    category: item?.category ?? "",
    cost: moneyValue(item?.cost),
    defaultPrice: moneyValue(item?.price),
    price: "",
  }
}

interface Props {
  // Absent to create a product.
  item?: CatalogProductRow
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}

export function CatalogProductDrawer({
  item,
  open,
  onOpenChange,
  onSaved,
}: Props) {
  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const form = useForm<ProductFormInput>({
    resolver: zodFormResolver<ProductFormInput>(productFieldsSchema),
    defaultValues: toValues(item),
  })
  const category = useWatch({ control: form.control, name: "category" })

  useEffect(() => {
    if (open) {
      form.reset(toValues(item))
      reset()
    }
  }, [open, item, form, reset])

  function onSubmit(values: ProductFormInput) {
    const fields = productPayload(values)
    run({
      action: () =>
        item
          ? updateCatalogProduct({ data: { id: item.id, ...fields } })
          : createCatalogProduct({ data: fields }),
      onSuccess: () => {
        toast.success(item ? "Producto actualizado" : "Producto creado", {
          description: `${fields.name} se ha guardado correctamente.`,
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
          <DrawerTitle>
            {item ? "Editar producto" : "Nuevo producto"}
          </DrawerTitle>
          <DrawerDescription>
            {item
              ? "Los cambios se aplican a todos los clubes que lo usan."
              : "Se añade al catálogo. Cada club lo agrega a su stock con su propio precio."}
          </DrawerDescription>
        </DrawerHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2"
          >
            <ProductFields control={form.control} category={category} />

            <DrawerFooter className="px-0 pt-4">
              <DrawerSubmitButton
                status={status}
                progress={progress}
                label={item ? "Guardar cambios" : "Crear producto"}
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
