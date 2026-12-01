import type { Control } from "react-hook-form"
import {
  FormControl,
  FormDescription,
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
import { formatCurrency, getCurrencySymbol } from "@/lib/app-settings"
import { stockCategoryLabel } from "@/lib/inventory"
import type { ClubFieldsInput, ProductFieldsInput } from "@/lib/product-form"

// The add and edit drawers' fields. Both forms hold the catalog's fields and
// the club's side by side.
export type ProductFormInput = ProductFieldsInput & ClubFieldsInput

const CATEGORIES = ["Drinks", "Equipment", "Accessories"]

export function ProductFields({
  control,
  category,
}: {
  control: Control<ProductFormInput>
  category: string
}) {
  const currencySymbol = getCurrencySymbol()
  // A category stored by an import isn't in the list; keep it selectable.
  const categories =
    CATEGORIES.includes(category) || !category
      ? CATEGORIES
      : [...CATEGORIES, category]
  return (
    <>
      <FormField
        control={control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Nombre del producto</FormLabel>
            <FormControl>
              <Input placeholder="p. ej. Botella de agua (500ml)" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="category"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Categoría</FormLabel>
            <Select onValueChange={field.onChange} value={field.value}>
              <FormControl>
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona una categoría" />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {stockCategoryLabel(c)}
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
          control={control}
          name="cost"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{`Costo (${currencySymbol})`}</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Opcional"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="defaultPrice"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{`Precio por defecto (${currencySymbol})`}</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Opcional"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </>
  )
}

export function ClubFields({
  control,
  defaultPrice,
}: {
  control: Control<ProductFormInput>
  defaultPrice: number | null
}) {
  const currencySymbol = getCurrencySymbol()
  return (
    <>
      <FormField
        control={control}
        name="price"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{`Precio en este club (${currencySymbol})`}</FormLabel>
            <FormControl>
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder={
                  defaultPrice == null
                    ? "Sin precio por defecto"
                    : `Por defecto: ${formatCurrency(defaultPrice)}`
                }
                {...field}
              />
            </FormControl>
            <FormDescription>
              Déjalo vacío para usar el precio por defecto.
            </FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />

      <div className="grid grid-cols-2 gap-3">
        <FormField
          control={control}
          name="stock"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Stock</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  min="0"
                  placeholder="0"
                  {...field}
                  value={field.value ?? ""}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="lowStockThreshold"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Umbral de stock bajo</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  min="0"
                  placeholder="p. ej. 10"
                  {...field}
                  value={field.value ?? ""}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </>
  )
}
