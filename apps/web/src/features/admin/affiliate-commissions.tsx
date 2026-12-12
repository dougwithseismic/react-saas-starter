/**
 * Admin → Affiliates → Commissions (PRD 86): every commission in a table that
 * filters, sorts and pages on the server, with totals per status for the
 * filter, a drawer with each commission's story and a menu of actions on
 * every row. All of it lives in the URL, so a view can be shared and Back
 * works. Reads only: billing's invoice listeners write commissions and
 * recording a payout marks them paid.
 */
import {
  type AdminCommission,
  type CommissionQuery,
  type CommissionSort,
  type CommissionStatus,
  type CommissionTotal,
  commissionPageSizes,
  commissionStatuses,
  decimalAmount,
  isReadOnly,
  isSampleData,
  toCsv,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Checkbox,
  cn,
  createDataTableColumnHelper,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  PanelSection,
  SearchField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TooltipProvider,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Copy,
  Download,
  ExternalLink,
  HandCoins,
  MoreHorizontal,
  X,
} from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import {
  capReason,
  commissionLabels,
  currentMonth,
  formatDate,
  formatMoney,
  payoutMethodLabels,
  previousMonth,
  rateLabel,
} from "../affiliates/copy";
import {
  affiliatesOptions,
  commissionsExportUrl,
  commissionsOptions,
  groupsOptions,
} from "../affiliates/queries";
import { sessionOptions } from "../auth/queries";
import { downloadText } from "../experiments/export";
import { ExportLink } from "./export-link";
import { Fact, Inspector, tickState, withIds } from "./list";
import {
  type AffiliateAdminSearch,
  affiliateAdminSearch,
  type CommissionRange,
} from "./search";

const statusTone: Record<
  CommissionStatus,
  "warning" | "tint" | "success" | "neutral"
> = {
  pending: "warning",
  approved: "tint",
  paid: "success",
  reversed: "neutral",
};
const statusHints: Record<CommissionStatus | "all", string> = {
  all: "every status",
  pending: "in the refund window",
  approved: "owed, not yet paid",
  paid: "recorded as paid",
  // A commission a cap cut to nothing is kept as reversed (PRD 138).
  reversed: "refunded, voided or capped",
};
const rangeLabels: Record<CommissionRange | "any", string> = {
  any: "Any time",
  "this-month": "This month",
  "last-month": "Last month",
  "90-days": "Last 90 days",
  custom: "Custom dates",
};
const sortLabels: Record<CommissionSort, string> = {
  earned: "Earned",
  amount: "Commission",
  affiliate: "Affiliate",
  status: "Status",
  approves: "Approves",
  paid: "Paid",
};
const defaultDir: Record<CommissionSort, "asc" | "desc"> = {
  earned: "desc",
  amount: "desc",
  affiliate: "asc",
  status: "asc",
  approves: "asc",
  paid: "desc",
};

/** A course sale's customer (PRD 99, part C1): the store order it came from. */
const orderLabel = (order: { number: number }) =>
  `Store order #${order.number}`;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
/** The UTC days a range covers, both ends included. */
export function rangeDates(
  search: Pick<AffiliateAdminSearch, "range" | "from" | "to">,
  now = new Date(),
): { from?: string; to?: string } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  switch (search.range) {
    case "this-month":
      return {
        from: isoDay(new Date(Date.UTC(year, month, 1))),
        to: isoDay(now),
      };
    case "last-month":
      return {
        from: isoDay(new Date(Date.UTC(year, month - 1, 1))),
        to: isoDay(new Date(Date.UTC(year, month, 0))),
      };
    case "90-days":
      return {
        from: isoDay(new Date(now.getTime() - 89 * 24 * 60 * 60 * 1000)),
        to: isoDay(now),
      };
    case "custom":
      return { from: search.from, to: search.to };
    default:
      return {};
  }
}

/** What the table asks the server for, from the page's URL. */
export function commissionQuery(search: AffiliateAdminSearch): CommissionQuery {
  return {
    status: search.status ? [search.status] : undefined,
    affiliateId: search.affiliate,
    groupId: search.group,
    tag: search.tag,
    ...rangeDates(search),
    q: search.q || undefined,
    sort: search.sort,
    dir: search.dir,
    page: search.page,
    pageSize: search.size,
  };
}

// The month whose statement pays a commission: last month's once it was
// approved before this month began, as payouts usually go, else this month's.
export function payoutMonth(commission: AdminCommission, now = new Date()) {
  const month = currentMonth(now);
  const approved = commission.approvedAt ?? commission.approvesAt;
  return approved.slice(0, 7) < month ? previousMonth(month) : month;
}

function moneyByCurrency(
  lines: Pick<CommissionTotal, "currency" | "amount">[],
) {
  const sums = new Map<string, number>();
  for (const line of lines)
    sums.set(line.currency, (sums.get(line.currency) ?? 0) + line.amount);
  return [...sums].map(([currency, amount]) => formatMoney(amount, currency));
}

const filterKeys = [
  "status",
  "affiliate",
  "group",
  "tag",
  "range",
  "from",
  "to",
  "q",
] as const;

const commissionCol = createDataTableColumnHelper<AdminCommission>();

export function CommissionsTab() {
  const search = affiliateAdminSearch.parse(useSearch({ strict: false }));
  const navigate = useNavigate();
  const set = useCallback(
    (patch: Partial<AffiliateAdminSearch>, keepPage = false) =>
      void navigate({
        to: "/admin/affiliates",
        search: (prev) => ({
          ...prev,
          ...patch,
          ...(keepPage ? {} : { page: undefined }),
        }),
      }),
    [navigate],
  );
  const query = commissionQuery(search);
  const list = useQuery(commissionsOptions(query));
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState(search.q ?? "");
  // The search this box last put in the URL. Only a change from elsewhere
  // (Back, a link) rewrites the box, so typing on isn't overwritten.
  const pushed = useRef(search.q);
  useEffect(() => {
    if (search.q !== pushed.current) {
      pushed.current = search.q;
      setTerm(search.q ?? "");
    }
  }, [search.q]);
  // Waits for a pause in typing before the URL (and the query) changes.
  useEffect(() => {
    const next = term.trim() || undefined;
    if (next === search.q) return;
    const timer = setTimeout(() => {
      pushed.current = next;
      set({ q: next });
    }, 250);
    return () => clearTimeout(timer);
  });

  const data = list.data;
  const rows = useMemo(() => data?.commissions ?? [], [data?.commissions]);
  const filtered = filterKeys.some((key) => search[key] !== undefined);
  const selected = rows.find((row) => row.id === search.selected);
  const pickedRows = useMemo(
    () => rows.filter((row) => picked.has(row.id)),
    [rows, picked],
  );
  const sort = search.sort ?? "earned";
  const dir = search.dir ?? defaultDir[sort];
  const sortBy = useCallback(
    (column: CommissionSort) =>
      set(
        {
          sort: column,
          dir:
            column === sort
              ? dir === "asc"
                ? "desc"
                : "asc"
              : defaultDir[column],
        },
        false,
      ),
    [dir, set, sort],
  );

  const columns = useMemo(
    () => [
      commissionCol.display({
        id: "pick",
        enableSorting: false,
        header: () => (
          <Checkbox
            aria-label="Pick every row on this page"
            checked={tickState(pickedRows.length, rows.length)}
            disabled={rows.length === 0}
            onCheckedChange={(value) =>
              setPicked((prev) =>
                withIds(
                  prev,
                  rows.map((row) => row.id),
                  value === true,
                ),
              )
            }
          />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <Checkbox
              aria-label={`Pick the ${formatMoney(item.amount, item.currency)} commission for ${item.affiliate.name}`}
              checked={picked.has(item.id)}
              onClick={(event) => event.stopPropagation()}
              onCheckedChange={(value) =>
                setPicked((prev) => withIds(prev, [item.id], value === true))
              }
            />
          );
        },
      }),
      commissionCol.display({
        id: "affiliate",
        enableSorting: false,
        meta: {
          ariaSort:
            sort === "affiliate"
              ? dir === "asc"
                ? "ascending"
                : "descending"
              : "none",
        },
        header: () => (
          <SortHeader column="affiliate" {...{ sort, dir, sortBy }} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="block max-w-52">
              <span className="block truncate text-foreground">
                {item.affiliate.name}
                {isSampleData(item.id) && <SampleDataBadge className="ml-2" />}
              </span>
              <span className="block truncate text-(--fr-text-muted)">
                <span className="md:hidden">
                  {formatDate(item.earnedAt)}
                  {item.organization
                    ? ` · ${item.organization.name}`
                    : item.order
                      ? ` · ${orderLabel(item.order)}`
                      : ""}
                </span>
                <span className="max-md:hidden">
                  {item.affiliate.group?.name ?? "No group"}
                </span>
              </span>
            </span>
          );
        },
      }),
      commissionCol.display({
        id: "customer",
        enableSorting: false,
        header: "Customer",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="block max-w-44 truncate">
              {item.organization?.name ??
                (item.order ? (
                  orderLabel(item.order)
                ) : (
                  <span className="text-(--fr-text-muted)">
                    {item.organizationId ? "Deleted organisation" : "—"}
                  </span>
                ))}
            </span>
          );
        },
      }),
      commissionCol.display({
        id: "amount",
        enableSorting: false,
        meta: {
          ariaSort:
            sort === "amount"
              ? dir === "asc"
                ? "ascending"
                : "descending"
              : "none",
        },
        header: () => (
          <div className="text-right">
            <SortHeader column="amount" {...{ sort, dir, sortBy }} />
          </div>
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="block text-right tabular-nums">
              <span className="block text-foreground">
                {formatMoney(item.amount, item.currency)}
              </span>
              {item.amount !== item.earned && (
                <span className="block text-(--fr-text-muted) line-through">
                  {formatMoney(item.earned, item.currency)}
                </span>
              )}
              {item.cap && (
                <span
                  className="block whitespace-nowrap text-(--fr-text-muted)"
                  title={capReason(item.cap, item.currency)}
                >
                  capped from {formatMoney(item.cap.uncapped, item.currency)}
                </span>
              )}
            </span>
          );
        },
      }),
      commissionCol.display({
        id: "base",
        enableSorting: false,
        header: () => <span className="block text-right">Invoice base</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {formatMoney(row.original.base, row.original.currency)}
          </span>
        ),
      }),
      commissionCol.display({
        id: "rate",
        enableSorting: false,
        header: () => <span className="block text-right">Rate</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {rateLabel(row.original.rateBasisPoints)}
          </span>
        ),
      }),
      commissionCol.display({
        id: "status",
        enableSorting: false,
        meta: {
          ariaSort:
            sort === "status"
              ? dir === "asc"
                ? "ascending"
                : "descending"
              : "none",
        },
        header: () => <SortHeader column="status" {...{ sort, dir, sortBy }} />,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div>
              <Badge variant={statusTone[item.status]}>
                {commissionLabels[item.status]}
              </Badge>
              <span className="block whitespace-nowrap pt-0.5 text-(--fr-text-muted)">
                {statusNote(item)}
              </span>
            </div>
          );
        },
      }),
      commissionCol.display({
        id: "campaign",
        enableSorting: false,
        header: "Campaign",
        cell: ({ row }) => (
          <span className="block max-w-32 truncate">
            {row.original.tag ?? (
              <span className="text-(--fr-text-muted)">—</span>
            )}
          </span>
        ),
      }),
      commissionCol.display({
        id: "earned",
        enableSorting: false,
        meta: {
          ariaSort:
            sort === "earned"
              ? dir === "asc"
                ? "ascending"
                : "descending"
              : "none",
        },
        header: () => <SortHeader column="earned" {...{ sort, dir, sortBy }} />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {formatDate(row.original.earnedAt)}
          </span>
        ),
      }),
      commissionCol.display({
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <RowMenu
              commission={item}
              readOnly={readOnly}
              onOnlyAffiliate={() =>
                set({
                  affiliate: item.affiliate.id,
                  selected: undefined,
                })
              }
            />
          );
        },
      }),
    ],
    [dir, picked, pickedRows.length, readOnly, rows, set, sort, sortBy],
  );

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex min-h-0 gap-0 rounded-(--fr-radius) border border-border bg-background">
        <div className="flex min-w-0 flex-1 flex-col">
          <StatusTotals
            totals={data?.totals}
            active={search.status}
            onPick={(status) =>
              set({
                status,
                selected: undefined,
              })
            }
          />
          <div className="flex flex-wrap items-center gap-2 border-border border-b px-2.5 py-2">
            {picked.size > 0 ? (
              <>
                <span className="pl-1 font-[550] text-foreground">
                  {picked.size} picked
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {moneyByCurrency(pickedRows).join(" · ")}
                </span>
                <span className="flex-1" />
                <Button
                  variant="secondary"
                  onClick={() => downloadPicked(pickedRows)}
                >
                  <Download />
                  Export picked
                </Button>
                <Button variant="ghost" onClick={() => setPicked(new Set())}>
                  Clear
                </Button>
              </>
            ) : (
              <Filters
                search={search}
                set={set}
                tags={data?.tags ?? []}
                term={term}
                setTerm={setTerm}
                filtered={filtered}
                exportHref={commissionsExportUrl(query)}
              />
            )}
          </div>
          <div className="min-h-0 p-3">
            {list.isError ? (
              <div className="p-2">
                <QueryError error={list.error} retry={() => list.refetch()} />
              </div>
            ) : data && data.totals.length === 0 && !filtered ? (
              <NoCommissions />
            ) : (
              <DataTable
                data={rows}
                columns={columns}
                getRowId={(row) => row.id}
                getRowProps={(row) => ({ "data-commission": row.id })}
                ariaLabel="Affiliate commissions"
                loading={list.isPending || list.isFetching}
                pageSizeOptions={commissionPageSizes}
                manualPagination={
                  data
                    ? {
                        page: data.page,
                        pageSize: data.pageSize,
                        total: data.total,
                        onPageChange: (page) => {
                          setPicked(new Set());
                          set({ page }, true);
                        },
                        onPageSizeChange: (size) => set({ size }),
                      }
                    : undefined
                }
                onRowClick={(row) =>
                  set(
                    {
                      selected: row.id === search.selected ? undefined : row.id,
                    },
                    true,
                  )
                }
                isRowSelected={(row) => row.id === search.selected}
                emptyState={
                  <span>
                    No commissions match these filters.{" "}
                    <button
                      type="button"
                      className="text-tint underline-offset-2 hover:underline"
                      onClick={() =>
                        set(
                          Object.fromEntries(
                            filterKeys.map((key) => [key, undefined]),
                          ),
                        )
                      }
                    >
                      Clear filters
                    </button>
                  </span>
                }
              />
            )}
          </div>
        </div>
        {selected && (
          <CommissionDrawer
            commission={selected}
            readOnly={readOnly}
            onClose={() => set({ selected: undefined }, true)}
          />
        )}
      </div>
    </TooltipProvider>
  );
}

function statusNote(row: AdminCommission) {
  switch (row.status) {
    case "pending":
      return `approves ${formatDate(row.approvesAt)}`;
    case "approved":
      return row.approvedAt ? `since ${formatDate(row.approvedAt)}` : "";
    case "paid":
      return row.paidAt ? `paid ${formatDate(row.paidAt)}` : "";
    case "reversed":
      // A cap left no room (PRD 138): kept as reversed so it's never paid.
      if (row.cap && row.earned === 0) return "capped to nothing";
      return row.reversedAt ? `on ${formatDate(row.reversedAt)}` : "";
  }
}

function StatusTotals({
  totals,
  active,
  onPick,
}: {
  totals: CommissionTotal[] | undefined;
  active: CommissionStatus | undefined;
  onPick: (status: CommissionStatus | undefined) => void;
}) {
  const tiles: (CommissionStatus | "all")[] = ["all", ...commissionStatuses];
  return (
    <fieldset className="m-0 grid min-w-0 grid-cols-5 gap-px border-border border-x-0 border-t-0 border-b bg-border p-0 max-md:grid-cols-2">
      <legend className="sr-only">Totals by status</legend>
      {tiles.map((tile) => {
        const lines = (totals ?? []).filter(
          (line) => tile === "all" || line.status === tile,
        );
        const count = lines.reduce((all, line) => all + line.count, 0);
        const money = moneyByCurrency(lines);
        const pressed = tile === "all" ? !active : active === tile;
        return (
          <button
            key={tile}
            type="button"
            aria-pressed={pressed}
            onClick={() => onPick(tile === "all" || pressed ? undefined : tile)}
            className={cn(
              "grid min-w-0 content-start gap-0.5 bg-background px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted",
              tile === "all" && "max-md:col-span-2",
              pressed &&
                "bg-(--fr-input) shadow-[inset_0_-2px_0_var(--fr-tint)]",
            )}
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {tile === "all" ? "All" : commissionLabels[tile]}
              <span className="text-(--fr-text-muted) tabular-nums">
                {totals ? count.toLocaleString("en-GB") : "–"}
              </span>
            </span>
            <span className="truncate font-[550] text-[15px] text-foreground tabular-nums leading-6">
              {totals ? (money.length ? money.join(" · ") : "—") : "…"}
            </span>
            <span className="truncate text-(--fr-text-muted) max-md:hidden">
              {statusHints[tile]}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}

function Filters({
  search,
  set,
  tags,
  term,
  setTerm,
  filtered,
  exportHref,
}: {
  search: AffiliateAdminSearch;
  set: (patch: Partial<AffiliateAdminSearch>) => void;
  tags: string[];
  term: string;
  setTerm: (value: string) => void;
  filtered: boolean;
  exportHref: string;
}) {
  const affiliates = useQuery(affiliatesOptions());
  const groups = useQuery(groupsOptions);
  const range = search.range ?? "any";
  return (
    <>
      <SearchField
        aria-label="Search commissions"
        placeholder="Affiliate, customer or invoice…"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        className="w-60 max-sm:w-full"
      />
      <FilterSelect
        label="Affiliate"
        value={search.affiliate}
        allLabel="All affiliates"
        options={(affiliates.data ?? []).map((affiliate) => ({
          value: affiliate.id,
          label: affiliate.name,
        }))}
        onChange={(affiliate) => set({ affiliate })}
      />
      <FilterSelect
        label="Group"
        value={search.group}
        allLabel="All groups"
        options={(groups.data ?? []).map((group) => ({
          value: group.id,
          label: group.name,
        }))}
        onChange={(group) => set({ group })}
      />
      <FilterSelect
        label="Campaign"
        value={search.tag}
        allLabel="All campaigns"
        options={tags.map((tag) => ({ value: tag, label: tag }))}
        onChange={(tag) => set({ tag })}
      />
      <Select
        value={range}
        onValueChange={(value) =>
          set(
            value === "any"
              ? { range: undefined, from: undefined, to: undefined }
              : value === "custom"
                ? {
                    range: "custom",
                    ...rangeDates({ range: "this-month" }),
                  }
                : {
                    range: value as CommissionRange,
                    from: undefined,
                    to: undefined,
                  },
          )
        }
      >
        <SelectTrigger aria-label="Earned" className="w-auto min-w-32">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(rangeLabels) as (keyof typeof rangeLabels)[]).map(
            (key) => (
              <SelectItem key={key} value={key}>
                {rangeLabels[key]}
              </SelectItem>
            ),
          )}
        </SelectContent>
      </Select>
      {range === "custom" && (
        <span className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="Earned from"
            value={search.from ?? ""}
            max={search.to}
            onChange={(event) => set({ from: event.target.value || undefined })}
            className="w-36"
          />
          <span className="text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="Earned to"
            value={search.to ?? ""}
            min={search.from}
            onChange={(event) => set({ to: event.target.value || undefined })}
            className="w-36"
          />
        </span>
      )}
      {filtered && (
        <Button
          variant="ghost"
          onClick={() => {
            setTerm("");
            set(Object.fromEntries(filterKeys.map((key) => [key, undefined])));
          }}
        >
          <X />
          Clear filters
        </Button>
      )}
      <span className="flex-1" />
      <ExportLink
        href={exportHref}
        hint="Every commission these filters match, as CSV"
      >
        <Download />
        Export
      </ExportLink>
    </>
  );
}

function FilterSelect({
  label,
  value,
  allLabel,
  options,
  onChange,
}: {
  label: string;
  value: string | undefined;
  allLabel: string;
  options: { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
}) {
  // A filter set from a link keeps showing until its options load.
  const known = !value || options.some((option) => option.value === value);
  return (
    <Select
      value={value ?? "all"}
      onValueChange={(next) => onChange(next === "all" ? undefined : next)}
    >
      <SelectTrigger
        aria-label={label}
        className={cn("w-auto min-w-32 max-w-48", value && "text-foreground")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {!known && value && (
          <SelectItem value={value}>{label}: picked</SelectItem>
        )}
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SortHeader({
  column,
  sort,
  dir,
  sortBy,
}: {
  column: CommissionSort;
  sort: CommissionSort;
  dir: "asc" | "desc";
  sortBy: (column: CommissionSort) => void;
}) {
  const active = sort === column;
  const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => sortBy(column)}
      className={cn(
        "-mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-foreground",
        active && "text-foreground",
      )}
    >
      {sortLabels[column]}
      <Icon className={cn("size-3", !active && "opacity-40")} />
    </button>
  );
}

function copy(text: string, what: string) {
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.success(`${what} copied`))
    .catch(() => toast.error(`Couldn't copy the ${what.toLowerCase()}`));
}

function RowMenu({
  commission,
  readOnly,
  onOnlyAffiliate,
}: {
  commission: AdminCommission;
  readOnly: boolean;
  onOnlyAffiliate: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Actions for the ${formatMoney(commission.amount, commission.currency)} commission`}
          onClick={(event) => event.stopPropagation()}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <CommissionActions
          commission={commission}
          readOnly={readOnly}
          onOnlyAffiliate={onOnlyAffiliate}
          Item={MenuAction}
          Separator={MenuSeparator}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type ActionProps = {
  asChild?: boolean;
  onSelect?: () => void;
  children: ReactNode;
};
type ActionItem = (props: ActionProps) => ReactNode;

const MenuAction = ({ children, ...props }: ActionProps) => (
  <DropdownMenuItem {...props}>{children}</DropdownMenuItem>
);
const MenuSeparator = () => <DropdownMenuSeparator />;
const DrawerAction = ({ asChild, onSelect, children }: ActionProps) => (
  <Button
    asChild={asChild}
    variant="ghost"
    className="justify-start"
    onClick={asChild ? undefined : onSelect}
  >
    {children}
  </Button>
);
const NoSeparator = () => null;

/** The actions on a commission, in its row menu and its drawer. */
function CommissionActions({
  commission,
  readOnly,
  onOnlyAffiliate,
  Item,
  Separator,
}: {
  commission: AdminCommission;
  readOnly: boolean;
  onOnlyAffiliate?: () => void;
  Item: ActionItem;
  Separator: () => ReactNode;
}) {
  return (
    <>
      <Item asChild>
        <Link
          to="/admin/affiliates"
          search={{ tab: "affiliates", selected: commission.affiliate.id }}
        >
          Open the affiliate
        </Link>
      </Item>
      {onOnlyAffiliate && (
        <Item onSelect={onOnlyAffiliate}>
          Only this affiliate's commissions
        </Item>
      )}
      {commission.organization && (
        <Item asChild>
          <Link
            to="/admin/organisations"
            search={{ selected: commission.organization.id }}
          >
            Open the customer
          </Link>
        </Item>
      )}
      {commission.order && (
        <Item asChild>
          <Link
            to="/admin/store/orders/$orderId"
            params={{ orderId: commission.order.id }}
          >
            Open the order
          </Link>
        </Item>
      )}
      {commission.invoiceUrl && (
        <Item asChild>
          <a href={commission.invoiceUrl} target="_blank" rel="noreferrer">
            {commission.order
              ? "Open the payment in Stripe"
              : "Open the invoice in Stripe"}
            <ExternalLink className="ml-auto size-3" />
          </a>
        </Item>
      )}
      <Separator />
      {commission.status === "approved" && !readOnly && (
        <Item asChild>
          <Link
            to="/admin/affiliates"
            search={{
              tab: "statement",
              month: payoutMonth(commission),
              selected: commission.affiliate.id,
            }}
          >
            <HandCoins className="size-3.5" />
            Record the payout
          </Link>
        </Item>
      )}
      {commission.payout && (
        <Item asChild>
          <Link
            to="/admin/affiliates"
            search={{ tab: "payouts", selected: commission.payout.id }}
          >
            View the payout
          </Link>
        </Item>
      )}
      <Item onSelect={() => copy(commission.id, "Commission ID")}>
        <Copy className="size-3.5" />
        Copy the commission ID
      </Item>
      <Item onSelect={() => copy(commission.invoiceId, "Invoice ID")}>
        <Copy className="size-3.5" />
        Copy the invoice ID
      </Item>
    </>
  );
}

function CommissionDrawer({
  commission: c,
  readOnly,
  onClose,
}: {
  commission: AdminCommission;
  readOnly: boolean;
  onClose: () => void;
}) {
  const money = (amount: number) => formatMoney(amount, c.currency);
  return (
    <Inspector
      title={`${money(c.amount)} · ${c.affiliate.name}`}
      onClose={onClose}
      // Inside a scrolling page: stays in view and scrolls on its own
      // rather than stretching the table.
      className="min-[1100px]:sticky min-[1100px]:top-0 min-[1100px]:max-h-[calc(100dvh-7rem)] min-[1100px]:self-start"
    >
      <PanelSection title="Status">
        <Fact label="Status">
          <Badge variant={statusTone[c.status]}>
            {commissionLabels[c.status]}
          </Badge>
        </Fact>
        <Fact label="Earned">{formatDate(c.earnedAt)}</Fact>
        {c.status === "pending" ? (
          <Fact label="Approves">
            {formatDate(c.approvesAt)}, unless refunded
          </Fact>
        ) : (
          c.approvedAt && (
            <Fact label="Approved">{formatDate(c.approvedAt)}</Fact>
          )
        )}
        {c.paidAt && (
          <Fact label="Paid">
            {formatDate(c.paidAt)}
            {c.paidBy ? ` by ${c.paidBy.name}` : ""}
          </Fact>
        )}
        {c.reversedAt && (
          <Fact label="Reversed">{formatDate(c.reversedAt)}</Fact>
        )}
      </PanelSection>
      <PanelSection title="Money">
        <Fact label="Invoice paid">{money(c.amountPaid)}</Fact>
        <Fact label="Tax">{money(c.tax)}</Fact>
        <Fact label="Base">{money(c.base)}</Fact>
        <Fact label="Rate">{rateLabel(c.rateBasisPoints)}</Fact>
        {c.cap && (
          <>
            <Fact label="Before the cap">{money(c.cap.uncapped)}</Fact>
            <Fact label="Capped">{capReason(c.cap, c.currency)}</Fact>
          </>
        )}
        <Fact label="Earned">{money(c.earned)}</Fact>
        {c.refunded > 0 && <Fact label="Refunded">{money(c.refunded)}</Fact>}
        <Fact label="Commission">{money(c.amount)}</Fact>
      </PanelSection>
      <PanelSection title="Who">
        <Fact label="Affiliate">
          <Link
            to="/admin/affiliates"
            search={{ tab: "affiliates", selected: c.affiliate.id }}
            className="text-tint hover:underline"
          >
            {c.affiliate.name}
          </Link>
        </Fact>
        <Fact label="Group">{c.affiliate.group?.name ?? "No group"}</Fact>
        <Fact label="Customer">
          {c.organization ? (
            <Link
              to="/admin/organisations"
              search={{ selected: c.organization.id }}
              className="text-tint hover:underline"
            >
              {c.organization.name}
            </Link>
          ) : c.order ? (
            <Link
              to="/admin/store/orders/$orderId"
              params={{ orderId: c.order.id }}
              className="text-tint hover:underline"
            >
              {orderLabel(c.order)}
            </Link>
          ) : c.organizationId ? (
            "Deleted organisation"
          ) : (
            "—"
          )}
        </Fact>
        <Fact label="Campaign">{c.tag ?? "—"}</Fact>
        <Fact label={c.order ? "Payment" : "Invoice"}>
          {c.invoiceUrl ? (
            <a
              href={c.invoiceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-tint hover:underline"
            >
              {c.invoiceId}
            </a>
          ) : (
            c.invoiceId
          )}
        </Fact>
      </PanelSection>
      {c.payout && (
        <PanelSection title="Payout">
          <Fact label="Month">{c.payout.month}</Fact>
          <Fact label="Method">
            {payoutMethodLabels[
              c.payout.method as keyof typeof payoutMethodLabels
            ] ?? c.payout.method}
          </Fact>
          {c.payout.reference && (
            <Fact label="Reference">{c.payout.reference}</Fact>
          )}
        </PanelSection>
      )}
      <PanelSection title="Actions">
        <div className="grid gap-1 pb-2">
          <CommissionActions
            commission={c}
            readOnly={readOnly}
            Item={DrawerAction}
            Separator={NoSeparator}
          />
        </div>
      </PanelSection>
    </Inspector>
  );
}

function NoCommissions() {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <HandCoins className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        No commissions yet
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        A commission is written when a customer an affiliate referred pays an
        invoice. It waits out the refund window as pending, then it's owed until
        you record the payout.
      </p>
    </div>
  );
}

/** The picked rows as a CSV the browser saves. */
function downloadPicked(rows: AdminCommission[]) {
  const csv = toCsv([
    [
      "commission_id",
      "earned_at",
      "status",
      "affiliate",
      "customer",
      "invoice_id",
      "currency",
      "commission",
      "campaign",
    ],
    ...rows.map((row) => [
      row.id,
      row.earnedAt,
      row.status,
      row.affiliate.name,
      row.organization?.name ?? (row.order ? orderLabel(row.order) : null),
      row.invoiceId,
      row.currency.toUpperCase(),
      decimalAmount(row.amount, row.currency),
      row.tag,
    ]),
  ]);
  downloadText(`${csv}\r\n`, "affiliate-commissions-picked.csv", "text/csv");
}
