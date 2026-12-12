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

export type DataTableManualPagination = {
  /** 1-based current page number (matches URL `?page=1`). */
  page: number;
  /** Total number of matching rows across all server pages. */
  total: number;
  /** Number of rows requested per server page. */
  pageSize: number;
  /** Called with the next 1-based page number. */
  onPageChange: (page: number) => void;
  /** Optional callback when the user switches rows-per-page. */
  onPageSizeChange?: (pageSize: number) => void;
};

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
  /** Server-side pagination state; bypasses client-side slicing. */
  manualPagination?: DataTableManualPagination;
  /** Initial sort order. */
  initialSorting?: SortingState;
  /** Show a live search input above the table with this placeholder. */
  searchPlaceholder?: string;
  /** Accessible label for the search input. */
  searchLabel?: string;
  /** Controlled search value (for URL-backed or server-side search). */
  searchValue?: string;
  /** Called when the controlled search input changes. */
  onSearchChange?: (value: string) => void;
  /** Custom row matcher for the live search input. */
  globalFilterFn?: (row: TData, query: string) => boolean;
  /** Extra filter or action controls placed alongside the search box. */
  toolbar?: ReactNode;
  /** Shown when there are no rows (or none match the search). */
  emptyState?: ReactNode;
  /** Render shimmer skeleton rows while loading (or dim rows during refetch). */
  loading?: boolean;
  /** Number of skeleton rows shown when loading with no data. Defaults to 5. */
  loadingRows?: number;
  /** Hide the footer bar when every row fits on one page (useful in compact reports). */
  hideFooterWhenSinglePage?: boolean;
  /** Optional handler making each row clickable and keyboard-activatable. */
  onRowClick?: (row: TData) => void;
  /** Marks the matching row with `data-state="selected"`. */
  isRowSelected?: (row: TData) => boolean;
  /** Optional extra attributes spread onto each body `<tr>` (e.g. `data-row`). */
  getRowProps?: (row: TData) => Record<string, unknown>;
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
  manualPagination,
  initialSorting = [],
  searchPlaceholder,
  searchLabel,
  searchValue,
  onSearchChange,
  globalFilterFn,
  toolbar,
  emptyState,
  loading = false,
  loadingRows = 5,
  hideFooterWhenSinglePage = false,
  onRowClick,
  isRowSelected,
  getRowProps,
  renderSubRow,
  ariaLabel,
  dense = false,
  className,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [internalSearch, setInternalSearch] = useState("");
  const isControlledSearch = searchValue !== undefined;
  const search = isControlledSearch ? searchValue : internalSearch;
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  });

  // When search is controlled externally (e.g. server-side `?q=`), don't
  // double-filter client-side. Otherwise apply custom matcher if given.
  const filteredData = useMemo(() => {
    if (isControlledSearch) return data;
    const query = search.trim().toLowerCase();
    if (!query || !globalFilterFn) return data;
    return data.filter((row) => globalFilterFn(row, query));
  }, [data, search, globalFilterFn, isControlledSearch]);

  const tableGlobalFilter = isControlledSearch || globalFilterFn ? "" : search;

  // Keep client pageIndex in bounds if the dataset shrinks (e.g. external filter).
  useEffect(() => {
    if (manualPagination) return;
    setPagination((prev) => {
      const maxPage = Math.max(
        0,
        Math.ceil(filteredData.length / prev.pageSize) - 1,
      );
      if (prev.pageIndex <= maxPage) return prev;
      return { ...prev, pageIndex: maxPage };
    });
  }, [filteredData.length, manualPagination]);

  const effectivePagination: PaginationState = manualPagination
    ? {
        pageIndex: Math.max(0, manualPagination.page - 1),
        pageSize: Math.max(1, manualPagination.pageSize),
      }
    : pagination;

  const table = useTable({
    features: dataTableFeatures,
    data: filteredData,
    columns,
    getRowId,
    globalFilterFn: "includesString",
    manualPagination: Boolean(manualPagination),
    rowCount: manualPagination?.total,
    state: {
      sorting,
      globalFilter: tableGlobalFilter,
      pagination: effectivePagination,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(search) : String(updater ?? "");
      if (isControlledSearch) {
        onSearchChange?.(next);
      } else {
        setInternalSearch(next);
        setPagination((prev) => ({ ...prev, pageIndex: 0 }));
      }
    },
    onPaginationChange: (updater) => {
      if (manualPagination) {
        const next =
          typeof updater === "function"
            ? updater(effectivePagination)
            : updater;
        if (next.pageSize !== effectivePagination.pageSize) {
          manualPagination.onPageSizeChange?.(next.pageSize);
        }
        if (next.pageIndex !== effectivePagination.pageIndex) {
          manualPagination.onPageChange(next.pageIndex + 1);
        }
        return;
      }
      setPagination(updater);
    },
  });

  const handleSearchChange = useCallback(
    (next: string) => {
      if (isControlledSearch) {
        onSearchChange?.(next);
      } else {
        setInternalSearch(next);
        setPagination((prev) => ({ ...prev, pageIndex: 0 }));
      }
    },
    [isControlledSearch, onSearchChange],
  );

  const rows = table.getRowModel().rows;
  const totalFiltered = manualPagination
    ? manualPagination.total
    : table.getFilteredRowModel().rows.length;
  const activePageSize = effectivePagination.pageSize;
  const pageCount = Math.max(1, Math.ceil(totalFiltered / activePageSize));
  const currentPage = Math.min(effectivePagination.pageIndex, pageCount - 1);
  const rangeStart = totalFiltered === 0 ? 0 : currentPage * activePageSize + 1;
  const rangeEnd = manualPagination
    ? Math.min(totalFiltered, currentPage * activePageSize + rows.length)
    : Math.min(totalFiltered, (currentPage + 1) * activePageSize);
  const canPreviousPage = currentPage > 0;
  const canNextPage = currentPage + 1 < pageCount;
  const showToolbar = Boolean(searchPlaceholder || toolbar);
  const minPageOption = pageSizeOptions[0] ?? pageSize;
  const canChangePageSize = manualPagination
    ? Boolean(manualPagination.onPageSizeChange)
    : true;
  const showPageSizePicker =
    canChangePageSize &&
    pageSizeOptions.length > 1 &&
    totalFiltered > minPageOption;
  const showPaginationBar =
    totalFiltered > 0 && !(hideFooterWhenSinglePage && pageCount <= 1);
  const showSkeleton = loading && rows.length === 0;
  const leafColumns = table.getAllLeafColumns();

  return (
    <div data-slot="data-table" className={cn("grid gap-2.5", className)}>
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {searchPlaceholder && (
              <InputGroup
                type="search"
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
                  const colMeta = header.column.columnDef.meta as
                    | {
                        className?: string;
                        headerClassName?: string;
                        ariaSort?: "ascending" | "descending" | "none";
                      }
                    | undefined;
                  const ariaSort =
                    colMeta?.ariaSort ??
                    (sortable
                      ? sorted === "asc"
                        ? "ascending"
                        : sorted === "desc"
                          ? "descending"
                          : "none"
                      : undefined);
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={ariaSort}
                      className={cn(
                        "h-9 text-[12px]",
                        colMeta?.className,
                        colMeta?.headerClassName,
                      )}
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
          <TableBody
            aria-busy={loading || undefined}
            className={cn(
              loading && rows.length > 0 && "opacity-60 transition-opacity",
            )}
          >
            {showSkeleton ? (
              Array.from(
                { length: Math.max(1, loadingRows) },
                (_, i) => `skeleton-${i + 1}`,
              ).map((rowKey) => (
                <TableRow
                  key={rowKey}
                  className={cn(
                    dense && "h-10",
                    "hover:text-(--fr-table-text)",
                  )}
                >
                  {leafColumns.map((col, colIdx) => {
                    const colMeta = col.columnDef.meta as
                      | { className?: string }
                      | undefined;
                    return (
                      <TableCell
                        key={col.id}
                        className={cn(
                          dense && "py-1.5 text-[12px]",
                          colMeta?.className,
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "block h-3.5 animate-pulse rounded bg-(--fr-input)",
                            colIdx === 0 ? "w-3/4" : "w-1/2",
                          )}
                        />
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow className="h-auto border-b-0 hover:text-(--fr-table-text)">
                <TableCell
                  colSpan={leafColumns.length}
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
                      {...(getRowProps?.(row.original) ?? {})}
                      data-state={selected ? "selected" : undefined}
                      aria-selected={selected || undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                      onClick={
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
                              onRowClick(row.original);
                            }
                          : undefined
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
                      {row.getAllCells().map((cell) => {
                        const colMeta = cell.column.columnDef.meta as
                          | { className?: string; isRowHeader?: boolean }
                          | undefined;
                        if (colMeta?.isRowHeader) {
                          return (
                            <th
                              key={cell.id}
                              scope="row"
                              data-slot="table-cell"
                              className={cn(
                                "h-12.75 whitespace-nowrap border-border border-r px-2.5 text-left font-normal last:border-r-0",
                                dense && "h-10 py-1.5 text-[12px]",
                                colMeta.className,
                              )}
                            >
                              <table.FlexRender cell={cell} />
                            </th>
                          );
                        }
                        return (
                          <TableCell
                            key={cell.id}
                            className={cn(
                              dense && "py-1.5 text-[12px]",
                              colMeta?.className,
                            )}
                          >
                            <table.FlexRender cell={cell} />
                          </TableCell>
                        );
                      })}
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
                  value={String(activePageSize)}
                  onValueChange={(value) => {
                    const nextSize = Number(value);
                    if (Number.isFinite(nextSize) && nextSize > 0) {
                      if (manualPagination) {
                        manualPagination.onPageSizeChange?.(nextSize);
                        manualPagination.onPageChange(1);
                      } else {
                        setPagination({ pageIndex: 0, pageSize: nextSize });
                      }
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
                  disabled={!canPreviousPage}
                  onClick={() => {
                    if (manualPagination) {
                      manualPagination.onPageChange(Math.max(1, currentPage));
                    } else {
                      table.previousPage();
                    }
                  }}
                >
                  <ChevronLeft /> Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  aria-label="Next page"
                  disabled={!canNextPage}
                  onClick={() => {
                    if (manualPagination) {
                      manualPagination.onPageChange(
                        Math.min(pageCount, currentPage + 2),
                      );
                    } else {
                      table.nextPage();
                    }
                  }}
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
