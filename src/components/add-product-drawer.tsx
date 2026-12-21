import { useEffect, useMemo, useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { IconPlus } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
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
  DrawerTrigger,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import { Form } from "@/components/ui/form"
import { zodFormResolver } from "@/lib/form"
import { formatCurrency } from "@/lib/app-settings"
import { errorMessage } from "@/lib/errors"
import { stockCategoryLabel } from "@/lib/inventory"
import { addClubProduct, searchProducts } from "@/lib/inventory.functions"
import {
  clubFieldsSchema,
  clubPayload,
  parseOptionalMoney,
  productFieldsSchema,
  productPayload,
} from "@/lib/product-form"

interface CatalogProduct {
  id: string
  name: string
  category: string
  price: number | null
}

const EMPTY: ProductFormInput = {
  name: "",
  category: "",
  cost: "",
  defaultPrice: "",
  price: "",
  stock: 0,
  // No default: the user must enter a threshold for every product.
  lowStockThreshold: undefined,
}

// Picking from the organization's catalog, or creating a new product in it.
type Choice = { kind: "search" } | { kind: "new" } | CatalogProduct

interface Props {
  trigger?: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSaved?: () => void
}

export function AddProductDrawer({
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onSaved,
}: Props) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = controlledOnOpenChange ?? setInternalOpen

  const [choice, setChoice] = useState<Choice>({ kind: "search" })
  const [query, setQuery] = useState("")
  // Null while a search is pending, so "no match" only shows for an answer.
  const [results, setResults] = useState<CatalogProduct[] | null>(null)
  const creating = "kind" in choice && choice.kind === "new"
  const picked = "kind" in choice ? null : choice

  const { status, progress, run, reset, schedule } = useSubmitLifecycle()
  const schema = useMemo(
    () =>
      creating
        ? productFieldsSchema.extend(clubFieldsSchema.shape)
        : clubFieldsSchema,
    [creating]
  )
  const form = useForm<ProductFormInput>({
    resolver: zodFormResolver<ProductFormInput>(schema),
    defaultValues: EMPTY,
  })
  const typedDefault = useWatch({ control: form.control, name: "defaultPrice" })
  const category = useWatch({ control: form.control, name: "category" })

  useEffect(() => {
    if (open) {
      form.reset(EMPTY)
      reset()
      setChoice({ kind: "search" })
      setQuery("")
      setResults(null)
    }
  }, [open, form, reset])

  useEffect(() => {
    if (!open || !("kind" in choice) || choice.kind !== "search") return
    let cancelled = false
    const timer = setTimeout(() => {
      searchProducts({ data: { query } }).then(
        (rows) => !cancelled && setResults(rows),
        () => !cancelled && setResults([])
      )
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, choice, query])

  function onSubmit(values: ProductFormInput) {
    const club = clubPayload(values)
    const name = picked ? picked.name : values.name.trim()
    run({
      action: () =>
        addClubProduct({
          data: picked
            ? { productId: picked.id, ...club }
            : { product: productPayload(values), ...club },
        }),
      onSuccess: () => {
        toast.success("Producto agregado", {
          description: `${name} se ha agregado al inventario del club.`,
        })
        onSaved?.()
        schedule(() => setOpen(false), 900)
      },
      onError: (error) => {
        toast.error("Algo salió mal", {
          description: errorMessage(
            error,
            "No se pudo agregar el producto. Inténtalo de nuevo."
          ),
        })
      },
    })
  }

  const defaultPrice = picked ? picked.price : parseOptionalMoney(typedDefault)

  return (
    <Drawer direction="right" open={open} onOpenChange={setOpen}>
      {trigger && <DrawerTrigger asChild>{trigger}</DrawerTrigger>}
      <SideDrawerContent>
        <DrawerHeader>
          <DrawerTitle>Agregar producto</DrawerTitle>
        </DrawerHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-2"
          >
            {"kind" in choice && choice.kind === "search" ? (
              <div className="flex flex-col gap-3">
                <Input
                  aria-label="Buscar en el catálogo"
                  placeholder="Buscar en el catálogo..."
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setResults(null)
                  }}
                  autoFocus
                />
                <ul className="flex flex-col gap-1" aria-label="Catálogo">
                  {results?.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setChoice(p)}
                        className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        <span>
                          {p.name}
                          <span className="ml-2 text-muted-foreground">
                            {stockCategoryLabel(p.category)}
                          </span>
                        </span>
                        <span className="text-muted-foreground">
                          {p.price == null
                            ? "Sin precio"
                            : formatCurrency(p.price)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {results === null ? (
                  <p className="text-sm text-muted-foreground">Buscando...</p>
                ) : (
                  results.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      {query.trim()
                        ? "Ningún producto del catálogo coincide."
                        : "El club ya tiene todos los productos del catálogo."}
                    </p>
                  )
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    form.setValue("name", query.trim())
                    setChoice({ kind: "new" })
                  }}
                >
                  <IconPlus className="size-4" />
                  Crear producto nuevo
                </Button>
              </div>
            ) : (
              <>
                <section className="flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium">
                      {creating ? "Producto nuevo (compartido)" : "Producto"}
                    </h3>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setChoice({ kind: "search" })}
                    >
                      Cambiar
                    </Button>
                  </div>
                  {picked ? (
                    <p className="text-sm">
                      {picked.name}
                      <span className="ml-2 text-muted-foreground">
                        {stockCategoryLabel(picked.category)}
                      </span>
                    </p>
                  ) : (
                    <>
                      <ProductFields
                        control={form.control}
                        category={category}
                      />
                      <p className="text-sm text-muted-foreground">
                        Se agrega al catálogo de la organización, donde los
                        demás clubes también pueden usarlo.
                      </p>
                    </>
                  )}
                </section>

                <section className="flex flex-col gap-4">
                  <h3 className="text-sm font-medium">Este club</h3>
                  <ClubFields
                    control={form.control}
                    defaultPrice={defaultPrice}
                  />
                </section>

                <DrawerFooter className="px-0 pt-4">
                  <DrawerSubmitButton
                    status={status}
                    progress={progress}
                    label="Agregar producto"
                  />
                  <DrawerClose asChild>
                    <Button
                      variant="outline"
                      disabled={status === "submitting"}
                    >
                      Cancelar
                    </Button>
                  </DrawerClose>
                </DrawerFooter>
              </>
            )}
          </form>
        </Form>
      </SideDrawerContent>
    </Drawer>
  )
}
