"use client"

import * as React from "react"
import { type ColumnFiltersState, type RowData, type SortingState, flexRender } from "@tanstack/react-table"
import {
  type LegacyColumnDef,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useLegacyTable,
} from "@tanstack/react-table/legacy"
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { motion, useReducedMotion } from "framer-motion"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

interface DataTableProps<TData extends RowData> {
  columns: LegacyColumnDef<TData, unknown>[]
  data: TData[]
  search: string
  onSearchChange: (value: string) => void
  getRowId: (row: TData) => string
  getSearchText: (row: TData) => string
  showColumnFilters?: boolean
  pageSize?: number
  highlightedRowId?: string | null
  itemLabel?: string
}

export function DataTable<TData extends RowData>({
  columns,
  data,
  search,
  onSearchChange,
  getRowId,
  getSearchText,
  showColumnFilters = false,
  pageSize,
  highlightedRowId,
  itemLabel = "players",
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([])
  const tableBodyRef = React.useRef<HTMLTableSectionElement>(null)
  const reduceMotion = useReducedMotion()
  const table = useLegacyTable({
    data,
    columns,
    getRowId,
    state: { sorting, columnFilters, globalFilter: search },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: onSearchChange,
    getColumnCanGlobalFilter: (column) => "getCanFilter" in column && column.getCanFilter(),
    globalFilterFn: (row, _columnId, value: string) =>
      getSearchText(row.original).toLowerCase().includes(value.toLowerCase()),
    initialState: { pagination: { pageIndex: 0, pageSize: pageSize ?? 20 } },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: pageSize ? getPaginationRowModel() : undefined,
  })

  const rows = table.getRowModel().rows

  React.useEffect(() => {
    if (!highlightedRowId) return
    const row = Array.from(tableBodyRef.current?.rows ?? []).find(
      (element) => element.dataset.rowId === highlightedRowId
    )
    row?.scrollIntoView({
      behavior: reduceMotion ? "instant" : "smooth",
      block: "center",
    })
  }, [highlightedRowId, rows, reduceMotion])

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
    >
      <div className="border-b border-border p-4">
        <Input
          aria-label="Search table"
          placeholder={`Search ${itemLabel}...`}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          className="max-w-sm"
        />
      </div>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const label = typeof header.column.columnDef.header === "string"
                  ? header.column.columnDef.header
                  : header.column.id
                const direction = header.column.getIsSorted()
                return (
                  <TableHead
                    key={header.id}
                    className="px-3 py-3 text-center"
                    aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined}
                  >
                    {header.isPlaceholder ? null : (
                      <div className="flex flex-col gap-2">
                        {header.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex items-center justify-center gap-1 rounded-sm hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {direction === "asc" ? <ArrowUp className="size-3" /> : direction === "desc" ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-50" />}
                          </button>
                        ) : flexRender(header.column.columnDef.header, header.getContext())}
                        {showColumnFilters && header.column.getCanFilter() && (
                          <Input
                            aria-label={`Filter ${label}`}
                            placeholder={`Filter ${label}`}
                            value={(header.column.getFilterValue() as string | undefined) ?? ""}
                            onChange={(event) => header.column.setFilterValue(event.target.value)}
                            className="h-8 min-w-24 text-xs"
                          />
                        )}
                      </div>
                    )}
                  </TableHead>
                )
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody ref={tableBodyRef}>
          {rows.length ? rows.map((row) => (
            <TableRow
              key={row.id}
              data-row-id={row.id}
              data-state={row.id === highlightedRowId ? "selected" : undefined}
            >
              {row.getVisibleCells().map((cell) => (
                // Images with max-width: 100% count as zero width when columns are sized, so content overlaps.
                <TableCell key={cell.id} className="px-3 py-3 text-center [&_img]:max-w-none">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          )) : (
            <TableRow>
              <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
                No {itemLabel} found.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {pageSize && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground">
          <span>
            {table.getFilteredRowModel().rows.length} {itemLabel} · Page {table.getState().pagination.pageIndex + 1} of {Math.max(table.getPageCount(), 1)}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
              Previous
            </Button>
            <Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
              Next
            </Button>
          </div>
        </div>
      )}
    </motion.div>
  )
}
