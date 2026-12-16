import { useState } from "react"
import {
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table"
import type {
  ColumnDef,
  ExpandedState,
  Row,
  SortingState,
} from "@tanstack/react-table"
import {
  IconChevronRight,
  IconChevronUp,
  IconChevronDown,
  IconDownload,
  IconSelector,
} from "@tabler/icons-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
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
import { exportRecords } from "@/lib/export"
import type { ExportFormat, ExportRecord } from "@/lib/export"

declare module "@tanstack/react-table" {
  interface ColumnMeta<TData, TValue> {
    className?: string
  }
}

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[]
  data: TData[]
  searchPlaceholder?: string
  pageSize?: number
  action?: React.ReactNode
  onRowHover?: (row: TData | null) => void
  isRowHighlighted?: (row: TData) => boolean
  /** Enables the CSV/JSON export menu. Defaults to true. */
  enableExport?: boolean
  /** Base name (without extension) for exported files. */
  exportFileName?: string
  /**
   * Nested rows (e.g. a series' classes), shown when their row is expanded.
   * Search, sorting and paging apply to the top-level rows; export lists the
   * nested rows in place of their parent.
   */
  getSubRows?: (row: TData) => TData[] | undefined
}

// Rows keyed by their record's id when they have one, so a row (and a
// dialog it has open) stays mounted when the list reloads and rows before it
// come or go. Rows without an id fall back to their position.
function rowId(row: unknown, index: number): string {
  return typeof row === "object" &&
    row !== null &&
    "id" in row &&
    typeof row.id === "string"
    ? row.id
    : String(index)
}

export function DataTable<TData, TValue>({
  columns,
  data,
  searchPlaceholder,
  pageSize = 10,
  action,
  onRowHover,
  isRowHighlighted,
  enableExport = true,
  exportFileName = "export",
  getSubRows,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([])
  const [globalFilter, setGlobalFilter] = useState("")
  const [expanded, setExpanded] = useState<ExpandedState>({})

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter, expanded },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onExpandedChange: setExpanded,
    getRowId: rowId,
    getSubRows,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    // A parent's rows stay with it on its page, and all of them show when it
    // matches the search.
    paginateExpandedRows: false,
    maxLeafRowFilterDepth: 0,
    initialState: { pagination: { pageSize } },
  })

  function handleExport(format: ExportFormat) {
    // Only accessor columns (those with a real value) are exported; display
    // columns like row actions are skipped. Respects the active search filter.
    const accessorCols = table
      .getAllLeafColumns()
      .filter((col) => col.accessorFn != null)
    const labelFor = (id: string) => {
      const header = accessorCols.find((c) => c.id === id)?.columnDef.header
      return typeof header === "string" ? header : id
    }
    const leaves = (row: Row<TData>) =>
      row.subRows.length ? row.getLeafRows() : [row]
    const records: ExportRecord[] = table
      .getFilteredRowModel()
      .rows.flatMap(leaves)
      .map((row) =>
        Object.fromEntries(
          accessorCols.map((col) => [labelFor(col.id), row.getValue(col.id)])
        )
      )
    exportRecords(records, format, exportFileName)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <Input
          placeholder={searchPlaceholder ?? "Buscar..."}
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          className="max-w-sm"
        />
        <div className="flex items-center gap-2">
          {enableExport && (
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
          )}
          {action}
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border bg-card shadow-sm">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const metaClass = header.column.columnDef.meta?.className
                  const centered = metaClass?.includes("text-center")
                  return (
                    <TableHead key={header.id} className={metaClass}>
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          className={cn(
                            "flex items-center gap-1 hover:text-foreground",
                            centered && "w-full justify-center"
                          )}
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                          {header.column.getIsSorted() === "asc" ? (
                            <IconChevronUp className="size-3.5" />
                          ) : header.column.getIsSorted() === "desc" ? (
                            <IconChevronDown className="size-3.5" />
                          ) : (
                            <IconSelector className="size-3.5 opacity-40" />
                          )}
                        </button>
                      ) : (
                        <div
                          className={cn(
                            centered && "text-center",
                            metaClass?.includes("text-right") && "text-right"
                          )}
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                        </div>
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-highlighted={
                    isRowHighlighted?.(row.original) || undefined
                  }
                  onMouseEnter={() => onRowHover?.(row.original)}
                  onMouseLeave={() => onRowHover?.(null)}
                  className={cn(
                    onRowHover && "cursor-default",
                    row.depth > 0 && "bg-muted/30",
                    "data-[highlighted=true]:bg-muted"
                  )}
                >
                  {row.getVisibleCells().map((cell, index) => {
                    const metaClass = cell.column.columnDef.meta?.className
                    const isRight = metaClass?.includes("text-right")
                    const content = flexRender(
                      cell.column.columnDef.cell,
                      cell.getContext()
                    )
                    return (
                      <TableCell key={cell.id} className={metaClass}>
                        <div className={cn(isRight && "flex justify-end")}>
                          {getSubRows && index === 0 ? (
                            <ExpandableCell row={row}>{content}</ExpandableCell>
                          ) : (
                            content
                          )}
                        </div>
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="py-8 text-center text-muted-foreground"
                >
                  Sin resultados.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {`Página ${table.getState().pagination.pageIndex + 1} de ${Math.max(table.getPageCount(), 1)}`}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            Anterior
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            Siguiente
          </Button>
        </div>
      </div>
    </div>
  )
}

// The first cell of a table with nested rows: the expand toggle on a parent,
// an indent on a nested row, and a blank of the toggle's width otherwise so
// the column stays aligned.
function ExpandableCell<TData>({
  row,
  children,
}: {
  row: Row<TData>
  children: React.ReactNode
}) {
  const expanded = row.getIsExpanded()
  return (
    <div className={cn("flex items-center gap-1", row.depth > 0 && "pl-7")}>
      {row.getCanExpand() ? (
        <Button
          variant="ghost"
          size="icon"
          className="size-6"
          aria-label={expanded ? "Ocultar fechas" : "Ver fechas"}
          aria-expanded={expanded}
          onClick={row.getToggleExpandedHandler()}
        >
          <IconChevronRight
            className={cn(
              "size-4 transition-transform",
              expanded && "rotate-90"
            )}
          />
        </Button>
      ) : (
        row.depth === 0 && <span className="size-6 shrink-0" />
      )}
      {children}
    </div>
  )
}
