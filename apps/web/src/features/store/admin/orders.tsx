/*
 * Admin → Store → Orders (PRD 93, part C): every order that reached
 * checkout's payment, newest first, searched by number, email or name and
 * filtered by what's left to do, all in the URL. Abandoned checkouts
 * aren't orders and don't show. An order paid in instalments (PRD 126)
 * says where its plan is.
 */
import {
  formatPrice,
  type OrderFilter,
  type OrderPlanState,
  type OrderStage,
  type OrderStatus,
  orderFilterLabels,
  orderFilters,
  orderPlanStateLabels,
  orderStageLabels,
  orderStatusLabels,
  siteExportPaths,
} from "@repo/contracts";
import {
  Badge,
  Segmented,
  SegmentedItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Download, Receipt } from "lucide-react";
import { Loading, QueryError } from "../../../components/query-state";
import { ExportLink } from "../../admin/export-link";
import { ClickableRow, EmptyRow, ListToolbar, Pager } from "../../admin/list";
import { adminOrdersOptions } from "../order-queries";
import { StoreTabs } from "./shared";

/** Where an order stands: what's left to do with it. */
export function StageBadge({ stage }: { stage: OrderStage }) {
  return (
    <Badge
      variant={
        stage === "unfulfilled"
          ? "warning"
          : stage === "fulfilled"
            ? "success"
            : stage === "cancelled"
              ? "outline"
              : "neutral"
      }
    >
      {orderStageLabels[stage]}
    </Badge>
  );
}

/** The payment, when it's more than plainly paid. */
export function PaymentBadge({ status }: { status: OrderStatus }) {
  if (status === "paid") return null;
  return (
    <Badge variant={status === "refunded" ? "destructive" : "neutral"}>
      {orderStatusLabels[status]}
    </Badge>
  );
}

/** A payment plan's state (PRD 126); a paused one needs a look. */
export function PlanBadge({ state }: { state: OrderPlanState | null }) {
  if (!state) return null;
  return (
    <Badge
      variant={
        state === "paused"
          ? "warning"
          : state === "complete"
            ? "success"
            : state === "stopped"
              ? "outline"
              : "tint"
      }
    >
      {orderPlanStateLabels[state]}
    </Badge>
  );
}

/** "2 Dec, 14:05": when something happened, in the admin's time. */
export function orderTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function EmptyState() {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <Receipt className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">No orders yet</h2>
      <p className="text-muted-foreground leading-[1.6]">
        Orders arrive here once Stripe takes the payment. Fulfil, cancel and
        refund them from each order's page; the buyer sees them in their
        account.
      </p>
    </div>
  );
}

export default function AdminStoreOrdersPage() {
  const search = useSearch({ from: "/admin/store/orders" });
  const navigate = useNavigate({ from: "/admin/store/orders" });
  const page = search.page ?? 1;
  const query = useQuery(
    adminOrdersOptions({ q: search.q, status: search.status, page }),
  );
  const data = query.data;
  const filtered = !!(search.q || search.status);
  const empty = data && data.counts.all === 0 && !search.q;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Store"
        total={data?.counts.all}
        search={search.q}
        searchLabel="Search orders"
        onSearch={
          empty
            ? undefined
            : (q) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    q: q || undefined,
                    page: undefined,
                  }),
                })
        }
        titleOnPhones={false}
      >
        <StoreTabs current="/admin/store/orders" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {query.isError ? (
          <div className="p-5">
            <QueryError error={query.error} retry={() => query.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : empty ? (
          <EmptyState />
        ) : (
          <>
            <div className="flex items-center gap-2.5 overflow-x-auto px-5 pt-4 pb-1">
              <Segmented
                type="single"
                aria-label="Show"
                className="w-auto min-w-max"
                value={search.status ?? "all"}
                onValueChange={(value) =>
                  value &&
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      status:
                        value === "all" ? undefined : (value as OrderFilter),
                      page: undefined,
                    }),
                  })
                }
              >
                <SegmentedItem value="all" className="px-2.5">
                  All{" "}
                  <span className="tabular-nums opacity-70">
                    {data.counts.all}
                  </span>
                </SegmentedItem>
                {orderFilters.map((filter) => (
                  <SegmentedItem key={filter} value={filter} className="px-2.5">
                    {orderFilterLabels[filter]}{" "}
                    <span className="tabular-nums opacity-70">
                      {data.counts[filter]}
                    </span>
                  </SegmentedItem>
                ))}
              </Segmented>
              <div className="flex-1" />
              {/* Every paid order, whatever the filter (PRD 134). */}
              <ExportLink
                href={siteExportPaths.orders}
                hint="A row per line of every paid order, as CSV"
                buttonClassName="shrink-0 gap-1.5 px-2"
              >
                <Download />
                Export orders
              </ExportLink>
              <ExportLink
                href={siteExportPaths.customers}
                hint="A row per buyer and currency across paid orders, as CSV"
                buttonClassName="shrink-0 gap-1.5 px-2"
              >
                <Download />
                Export customers
              </ExportLink>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right max-md:hidden">
                    Items
                  </TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right max-lg:hidden">
                    Placed
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.length === 0 ? (
                  <EmptyRow columns={5}>
                    {filtered ? "No order matches." : "No orders here yet."}
                  </EmptyRow>
                ) : (
                  data.items.map((row) => (
                    <ClickableRow
                      key={row.id}
                      onActivate={() =>
                        void navigate({
                          to: "/admin/store/orders/$orderId",
                          params: { orderId: row.id },
                        })
                      }
                    >
                      <TableCell className="max-w-0 w-[45%]">
                        <span className="grid min-w-0">
                          <Link
                            to="/admin/store/orders/$orderId"
                            params={{ orderId: row.id }}
                            className="truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                          >
                            #{row.number}
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              {row.name ?? row.email ?? "No name"}
                            </span>
                          </Link>
                          {row.name && row.email && (
                            <span className="truncate text-(--fr-text-muted) text-[11px]">
                              {row.email}
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="flex flex-wrap items-center gap-1">
                          <StageBadge stage={row.stage} />
                          <PaymentBadge status={row.status} />
                          <PlanBadge state={row.plan ?? null} />
                          {row.oversold && (
                            <Badge
                              variant="destructive"
                              title="Paying took more stock than was left"
                            >
                              Oversold
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums max-md:hidden">
                        {row.items}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {formatPrice(row.total, row.currency)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right text-(--fr-text-muted) max-lg:hidden">
                        {orderTime(row.paidAt ?? row.createdAt)}
                      </TableCell>
                    </ClickableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </>
        )}
      </div>
      {data && (
        <Pager
          page={page}
          pageSize={data.pageSize}
          total={data.total}
          onPage={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                page: next > 1 ? next : undefined,
              }),
            })
          }
        />
      )}
    </div>
  );
}
