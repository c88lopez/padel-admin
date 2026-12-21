import { Fragment, useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import {
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconPencil,
  IconPlus,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { SaleDrawer } from "@/components/sale-drawer"
import { saleTotal } from "@/lib/sales"
import { listSales } from "@/lib/sales.functions"
import type { SaleRecord } from "@/lib/sales.functions"
import type { ClubProductRow } from "@/lib/inventory"
import { listClubProducts } from "@/lib/inventory.functions"
import { exportRecords } from "@/lib/export"
import type { ExportFormat } from "@/lib/export"
import { formatCurrency } from "@/lib/app-settings"
import { useCan } from "@/hooks/use-permissions"

export const Route = createFileRoute("/_authenticated/inventory/sales-log")({
  loader: async () => ({
    sales: await listSales(),
    products: await listClubProducts(),
  }),
  component: SalesLogPage,
})

function canStillEdit(sale: SaleRecord) {
  return (
    sale.editableUntil !== null && new Date() < new Date(sale.editableUntil)
  )
}

function EditSaleButton({
  sale,
  products,
}: {
  sale: SaleRecord
  products: ClubProductRow[]
}) {
  const router = useRouter()
  // The sale as it was when Edit was clicked: saving reloads the list, and a
  // new record would reset the drawer before it closes.
  const [editing, setEditing] = useState(sale)
  const [open, setOpen] = useState(false)
  // React sends the drawer's clicks (a portal) up to the row, which would
  // expand or collapse it.
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label="Editar venta"
        onClick={() => {
          setEditing(sale)
          setOpen(true)
        }}
      >
        <IconPencil className="size-4" />
      </Button>
      <SaleDrawer
        sale={editing}
        products={products}
        open={open}
        onOpenChange={setOpen}
        onSaved={() => router.invalidate()}
      />
    </div>
  )
}

function SalesLogPage() {
  const router = useRouter()
  const canManage = useCan("inventory:manage")
  const { sales: salesData, products } = Route.useLoaderData()
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState("")

  const toggle = (id: string) =>
    setExpandedRows((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })

  const filtered = filter
    ? salesData.filter(
        (s) =>
          s.date.includes(filter) ||
          s.soldBy.toLowerCase().includes(filter.toLowerCase()) ||
          s.items.some((i) =>
            i.item.toLowerCase().includes(filter.toLowerCase())
          )
      )
    : salesData

  function handleExport(format: ExportFormat) {
    const records = filtered.map((sale) => ({
      ["Fecha"]: sale.date,
      ["Vendido por"]: sale.soldBy,
      ["Artículos"]: sale.items
        .map((i) => `${i.quantity}x ${i.item}`)
        .join("; "),
      ["Cantidad de artículos"]: sale.items.length,
      ["Total"]: saleTotal(sale),
    }))
    exportRecords(records, format, "sales-log")
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Registro de ventas"
        description="Haz clic en una fila para ver sus líneas."
        action={
          canManage && (
            <SaleDrawer
              products={products}
              onSaved={() => router.invalidate()}
              trigger={
                <Button size="sm">
                  <IconPlus className="size-4" />
                  {"Nueva venta"}
                </Button>
              }
            />
          )
        }
      />

      <div className="flex items-center justify-between gap-4">
        <Input
          placeholder="Buscar ventas..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="max-w-sm"
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <IconDownload className="size-4" />
              {"Exportar"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => handleExport("csv")}>
              Exportar como CSV
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleExport("json")}>
              Exportar como JSON
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="overflow-x-auto rounded-md border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>Fecha</TableHead>
              <TableHead>Vendido por</TableHead>
              <TableHead>Artículos</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-8 text-center text-muted-foreground"
                >
                  Sin resultados.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((sale) => {
                const expanded = expandedRows.has(sale.id)
                const total = saleTotal(sale)
                return (
                  <Fragment key={sale.id}>
                    <TableRow
                      className="cursor-pointer"
                      onClick={() => toggle(sale.id)}
                    >
                      <TableCell className="pr-0">
                        {expanded ? (
                          <IconChevronDown className="size-4 text-muted-foreground" />
                        ) : (
                          <IconChevronRight className="size-4 text-muted-foreground" />
                        )}
                      </TableCell>
                      <TableCell>{sale.date}</TableCell>
                      <TableCell>{sale.soldBy}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {sale.items.length === 1
                          ? `${sale.items.length} artículo`
                          : `${sale.items.length} artículos`}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(total)}
                      </TableCell>
                      <TableCell className="py-0">
                        {canManage && canStillEdit(sale) && (
                          <EditSaleButton sale={sale} products={products} />
                        )}
                      </TableCell>
                    </TableRow>

                    {expanded && (
                      <TableRow key={`${sale.id}-detail`} data-detail>
                        <TableCell colSpan={6} className="bg-muted/30 p-0">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="pl-8">Producto</TableHead>
                                <TableHead className="w-20">Cant.</TableHead>
                                <TableHead className="w-32">
                                  Precio unitario
                                </TableHead>
                                <TableHead className="w-32 text-right">
                                  Subtotal
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {sale.items.map((line, i) => (
                                <TableRow key={i}>
                                  <TableCell className="pl-8">
                                    {line.item}
                                  </TableCell>
                                  <TableCell>{line.quantity}</TableCell>
                                  <TableCell>
                                    {formatCurrency(line.unitPrice)}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    {formatCurrency(
                                      line.quantity * line.unitPrice
                                    )}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
