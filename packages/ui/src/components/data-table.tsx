/*
 * DataTable (PRD 157): a reusable, accessible TanStack Table v9 wrapper
 * styled with the Framer admin tokens. Defaults to 10 rows per page with
 * page controls, optional page-size selector, sortable column headers,
 * live search, custom toolbar slot, clickable rows and expandable sub-rows.
 */
import {
  type ColumnDef,
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  type PaginationState,
  type RowData,
  rowPaginationFeature,
  rowSortingFeature,
  type SortingState,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Search,
  X,
} from "lucide-react";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { cn } from "../lib/utils";
import { Button } from "./button";
import { InputGroup } from "./form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";

/** Stable TanStack Table v9 feature set shared by every DataTable. */
export const dataTableFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: {
    includesString: filterFn_includesString,
  },
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
    datetime: sortFn_datetime,
    text: sortFn_text,
  },
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
});

export type DataTableFeatures = typeof dataTableFeatures;
export type DataTableColumnDef<
  TData extends RowData,
  TValue = unknown,
> = ColumnDef<DataTableFeatures, TData, TValue>;
export type DataTableSortingState = SortingState;
export type DataTablePaginationState = PaginationState;

/** Typed column helper bound to DataTable's feature registry. */
export function createDataTableColumnHelper<TData extends RowData>() {
  return createColumnHelper<DataTableFeatures, TData>();
}

const defaultPageSizeOptions = [10, 25, 50] as const;

export type DataTableProps<TData extends RowData> = {
  /** Rows to display (stable reference recommended). */
  data: TData[];
  /** Column definitions (stable reference recommended). */
  // biome-ignore lint/suspicious/noExplicitAny: TanStack ColumnDef is invariant in TValue across columns with different value types
  columns: readonly DataTableColumnDef<TData, any>[];
  /** Stable key for each row. */
  getRowId?: (row: TData, index: number) => string;
  /** Initial rows per page. Defaults to 10. */
  pageSize?: number;
  /** Page sizes offered in the footer selector. Pass `[]` to hide it. */
  pageSizeOptions?: readonly number[];
  /** Initial sort order. */
  initialSorting?: SortingState;
  /** Show a live search input above the table with this placeholder. */
  searchPlaceholder?: string;
  /** Accessible label for the search input. */
  searchLabel?: string;
  /** Custom row matcher for the live search input. */
  globalFilterFn?: (row: TData, query: string) => boolean;
  /** Extra filter or action controls placed alongside the search box. */
  toolbar?: ReactNode;
  /** Shown when there are no rows (or none match the search). */
  emptyState?: ReactNode;
  /** Optional handler making each row clickable and keyboard-activatable. */
  onRowClick?: (row: TData) => void;
  /** Marks the matching row with `data-state="selected"`. */
  isRowSelected?: (row: TData) => boolean;
  /** Optional extra row rendered directly beneath a row (e.g. error/stack). */
  renderSubRow?: (row: TData) => ReactNode;
  /** Accessible label for the table element. */
  ariaLabel?: string;
  /** Compact row height (40px instead of 51px) for dense logs. */
  dense?: boolean;
  className?: string;
};

export function DataTable<TData extends RowData>({
  data,
  columns,
  getRowId,
  pageSize = 10,
  pageSizeOptions = defaultPageSizeOptions,
  initialSorting = [],
  searchPlaceholder,
  searchLabel,
  globalFilterFn,
  toolbar,
  emptyState,
  onRowClick,
  isRowSelected,
  renderSubRow,
  ariaLabel,
  dense = false,
  className,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [search, setSearch] = useState("");
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  });

  // When a custom matcher is provided, filter before TanStack sorts & pages
  // so nested fields, arrays, or formatted strings work cleanly.
  const filteredData = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query || !globalFilterFn) return data;
    return data.filter((row) => globalFilterFn(row, query));
  }, [data, search, globalFilterFn]);

  const tableGlobalFilter = globalFilterFn ? "" : search;

  // Keep pageIndex in bounds if the dataset shrinks (e.g. external filter).
  useEffect(() => {
    setPagination((prev) => {
      const maxPage = Math.max(
        0,
        Math.ceil(filteredData.length / prev.pageSize) - 1,
      );
      if (prev.pageIndex <= maxPage) return prev;
      return { ...prev, pageIndex: maxPage };
    });
  }, [filteredData.length]);

  const table = useTable({
    features: dataTableFeatures,
    data: filteredData,
    columns,
    getRowId,
    globalFilterFn: "includesString",
    state: {
      sorting,
      globalFilter: tableGlobalFilter,
      pagination,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(search) : String(updater ?? "");
      setSearch(next);
      setPagination((prev) => ({ ...prev, pageIndex: 0 }));
    },
    onPaginationChange: setPagination,
  });

  const handleSearchChange = useCallback((next: string) => {
    setSearch(next);
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, []);

  const rows = table.getRowModel().rows;
  const totalFiltered = table.getFilteredRowModel().rows.length;
  const pageCount = Math.max(1, table.getPageCount());
  const currentPage = Math.min(pagination.pageIndex, pageCount - 1);
  const rangeStart =
    totalFiltered === 0 ? 0 : currentPage * pagination.pageSize + 1;
  const rangeEnd = Math.min(
    totalFiltered,
    (currentPage + 1) * pagination.pageSize,
  );
  const showToolbar = Boolean(searchPlaceholder || toolbar);
  const minPageOption = pageSizeOptions[0] ?? pageSize;
  const showPageSizePicker =
    pageSizeOptions.length > 1 && totalFiltered > minPageOption;
  const showPaginationBar = totalFiltered > 0;

  return (
    <div data-slot="data-table" className={cn("grid gap-2.5", className)}>
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {searchPlaceholder && (
              <InputGroup
                value={search}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchLabel ?? searchPlaceholder}
                className="max-w-64"
                leading={<Search aria-hidden />}
                trailing={
                  search ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => handleSearchChange("")}
                      className="flex size-5 items-center justify-center rounded-sm text-(--fr-text-muted) hover:bg-button hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  ) : null
                }
              />
            )}
            {toolbar}
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-border">
        <Table aria-label={ariaLabel}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="h-9 bg-(--fr-input)/40">
                {headerGroup.headers.map((header) => {
                  const sortable = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  const ariaSort = sortable
                    ? sorted === "asc"
                      ? "ascending"
                      : sorted === "desc"
                        ? "descending"
                        : "none"
                    : undefined;
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={ariaSort}
                      className="h-9 text-[12px]"
                    >
                      {header.isPlaceholder ? null : sortable ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="-mx-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-left font-[550] text-(--fr-table-header) transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--fr-input-border-active)"
                        >
                          <table.FlexRender header={header} />
                          {sorted === "asc" ? (
                            <ArrowUp
                              aria-hidden
                              className="size-3 shrink-0 text-foreground"
                            />
                          ) : sorted === "desc" ? (
                            <ArrowDown
                              aria-hidden
                              className="size-3 shrink-0 text-foreground"
                            />
                          ) : (
                            <ChevronsUpDown
                              aria-hidden
                              className="size-3 shrink-0 opacity-50"
                            />
                          )}
                        </button>
                      ) : (
                        <span className="font-[550]">
                          <table.FlexRender header={header} />
                        </span>
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow className="h-auto border-b-0 hover:text-(--fr-table-text)">
                <TableCell
                  colSpan={table.getAllLeafColumns().length}
                  className="max-w-none whitespace-normal p-6 text-center text-(--fr-text-muted)"
                >
                  {emptyState ?? "No matching rows."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => {
                const selected = isRowSelected?.(row.original) ?? false;
                const subRow = renderSubRow?.(row.original);
                return (
                  <Fragment key={row.id}>
                    <TableRow
                      data-state={selected ? "selected" : undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                      onClick={
                        onRowClick ? () => onRowClick(row.original) : undefined
                      }
                      onKeyDown={
                        onRowClick
                          ? (event) => {
                              if (
                                event.target !== event.currentTarget &&
                                (event.target as HTMLElement).closest(
                                  "a,button,input,select,textarea,details,summary",
                                )
                              ) {
                                return;
                              }
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                onRowClick(row.original);
                              }
                            }
                          : undefined
                      }
                      className={cn(
                        dense && "h-10",
                        onRowClick &&
                          "cursor-pointer hover:bg-(--fr-input)/50 focus-visible:bg-(--fr-input)/60 focus-visible:outline-none",
                        subRow && "border-b-0",
                      )}
                    >
                      {row.getAllCells().map((cell) => (
                        <TableCell
                          key={cell.id}
                          className={cn(dense && "py-1.5 text-[12px]")}
                        >
                          <table.FlexRender cell={cell} />
                        </TableCell>
                      ))}
                    </TableRow>
                    {subRow && (
                      <TableRow className="h-auto bg-(--fr-input)/25 hover:text-(--fr-table-text)">
                        <TableCell
                          colSpan={row.getAllCells().length}
                          className="max-w-none whitespace-normal px-2.5 pt-0 pb-2.5 text-[12px]"
                        >
                          {subRow}
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {showPaginationBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-(--fr-text-muted) text-[12px]">
          <span className="tabular-nums">
            Showing {rangeStart}–{rangeEnd} of {totalFiltered}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {showPageSizePicker && (
              <div className="flex items-center gap-1.5">
                <span className="text-(--fr-text-muted)">Rows</span>
                <Select
                  value={String(pagination.pageSize)}
                  onValueChange={(value) => {
                    const nextSize = Number(value);
                    if (Number.isFinite(nextSize) && nextSize > 0) {
                      setPagination({ pageIndex: 0, pageSize: nextSize });
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label="Rows per page"
                    className="h-7 w-auto min-w-16 text-[12px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {pageSizeOptions.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {pageCount > 1 && (
              <div className="flex items-center gap-1.5">
                <span className="tabular-nums">
                  Page {currentPage + 1} of {pageCount}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  aria-label="Previous page"
                  disabled={!table.getCanPreviousPage()}
                  onClick={() => table.previousPage()}
                >
                  <ChevronLeft /> Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  aria-label="Next page"
                  disabled={!table.getCanNextPage()}
                  onClick={() => table.nextPage()}
                >
                  Next <ChevronRight />
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
