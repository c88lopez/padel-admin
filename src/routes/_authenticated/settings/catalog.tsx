import { useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import type { ColumnDef } from "@tanstack/react-table"
import { IconPlus } from "@tabler/icons-react"
import { toast } from "sonner"
import { ensurePermission } from "@/lib/route-guards"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/data-table"
import { RowActions } from "@/components/row-actions"
import { CatalogProductDrawer } from "@/components/catalog-product-drawer"
import { formatCurrency } from "@/lib/app-settings"
import { errorMessage } from "@/lib/errors"
import { stockCategoryLabel } from "@/lib/inventory"
import type { CatalogProductRow } from "@/lib/inventory"
import { deleteCatalogProduct, listCatalog } from "@/lib/catalog.functions"

// The organization's product catalog, shared by its clubs. What each club
// charges and holds is on its stock page.
export const Route = createFileRoute("/_authenticated/settings/catalog")({
  beforeLoad: ({ context }) =>
    ensurePermission(context.user.role, "catalog:manage"),
  loader: () => listCatalog(),
  component: CatalogSettingsPage,
})

function money(amount: number | null) {
  return amount == null ? (
    <span className="text-muted-foreground">—</span>
  ) : (
    formatCurrency(amount)
  )
}

function CatalogActions({ item }: { item: CatalogProductRow }) {
  const router = useRouter()
  const [editOpen, setEditOpen] = useState(false)

  async function handleDelete() {
    try {
      await deleteCatalogProduct({ data: { id: item.id } })
      toast.success("Producto eliminado del catálogo", {
        description: item.name,
      })
      router.invalidate()
    } catch (error) {
      toast.error("No se pudo eliminar el producto", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  return (
    <>
      <CatalogProductDrawer
        item={item}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={() => router.invalidate()}
      />
      <RowActions
        onEdit={() => setEditOpen(true)}
        onDelete={handleDelete}
        deleteLabel="Eliminar del catálogo"
      />
    </>
  )
}

const columns: ColumnDef<CatalogProductRow>[] = [
  {
    accessorKey: "name",
    header: "Producto",
  },
  {
    accessorKey: "category",
    header: "Categoría",
    cell: ({ row }) => (
      <Badge variant="outline">
        {stockCategoryLabel(row.original.category)}
      </Badge>
    ),
  },
  {
    accessorKey: "price",
    header: "Precio por defecto",
    cell: ({ row }) => money(row.original.price),
  },
  {
    accessorKey: "cost",
    header: "Costo",
    cell: ({ row }) => money(row.original.cost),
  },
  {
    id: "clubs",
    header: "Clubes",
    accessorFn: (row) => row.clubs.map((c) => c.name).join(", "),
    cell: ({ row }) =>
      row.original.clubs.length === 0 ? (
        <span className="text-muted-foreground">Ninguno</span>
      ) : (
        <div className="flex flex-wrap gap-1">
          {row.original.clubs.map((c) => (
            <Badge key={c.id} variant="secondary">
              {c.name}
            </Badge>
          ))}
        </div>
      ),
  },
  {
    id: "actions",
    enableSorting: false,
    meta: { className: "text-right" },
    cell: ({ row }) => <CatalogActions item={row.original} />,
  },
]

function CatalogSettingsPage() {
  const router = useRouter()
  const products = Route.useLoaderData()
  const [createOpen, setCreateOpen] = useState(false)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-medium">Catálogo</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Los productos que comparten todos los clubes de la organización.
            Cada club fija su precio y su stock en Inventario → Stock.
          </p>
        </div>
        <div className="shrink-0">
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <IconPlus className="size-4" />
            {"Nuevo producto"}
          </Button>
          <CatalogProductDrawer
            open={createOpen}
            onOpenChange={setCreateOpen}
            onSaved={() => router.invalidate()}
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        data={products}
        searchPlaceholder="Buscar productos..."
        exportFileName="catalog"
      />
    </div>
  )
}
