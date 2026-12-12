/*
 * Admin → Gifts (PRD 121): gift memberships sold, with how many were
 * redeemed, are still waiting, and were refunded; each gift's buyer,
 * recipient and where its term went.
 */
import { type AdminGift, giftTitle } from "@repo/contracts";
import {
  Badge,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Gift } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { QueryError } from "../../components/query-state";
import { formatDate, formatMoney } from "../billing/copy";
import { adminGiftsOptions } from "../gifts/queries";
import { ListToolbar } from "./list";

function GiftState({ gift }: { gift: AdminGift }) {
  if (gift.status === "refunded")
    return <Badge variant="neutral">Refunded</Badge>;
  if (gift.redeemedAt) return <Badge variant="tint">Redeemed</Badge>;
  return (
    <Badge variant="warning">
      {gift.sentAt || new Date(gift.sendAt) <= new Date()
        ? "Waiting"
        : `Sends ${formatDate(gift.sendAt)}`}
    </Badge>
  );
}

const giftCol = createDataTableColumnHelper<AdminGift>();

export default function AdminGiftsPage() {
  const search = useSearch({ from: "/admin/gifts" });
  const navigate = useNavigate({ from: "/admin/gifts" });
  const list = useQuery(
    adminGiftsOptions({ q: search.q, page: search.page ?? 1 }),
  );
  const [queryInput, setQueryInput] = useState(search.q ?? "");

  useEffect(() => {
    setQueryInput(search.q ?? "");
  }, [search.q]);

  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === (search.q ?? "")) return;
    if (!trimmed) {
      void navigate({
        search: (prev) => ({ ...prev, q: undefined, page: undefined }),
      });
      return;
    }
    const timer = setTimeout(() => {
      void navigate({
        search: (prev) => ({ ...prev, q: trimmed, page: undefined }),
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [queryInput, search.q, navigate]);

  const columns = useMemo(
    () => [
      giftCol.accessor("recipientEmail", {
        header: "To",
        cell: (info) => (
          <span className="font-[550] text-foreground">{info.getValue()}</span>
        ),
      }),
      giftCol.accessor((row) => giftTitle(row.plan, row.months), {
        id: "gift",
        header: "Gift",
        cell: (info) => info.getValue(),
      }),
      giftCol.accessor(
        (row) =>
          row.status === "refunded"
            ? "refunded"
            : row.redeemedAt
              ? "redeemed"
              : "waiting",
        {
          id: "state",
          header: "State",
          cell: ({ row }) => <GiftState gift={row.original} />,
        },
      ),
      giftCol.accessor((row) => row.amount ?? -1, {
        id: "paid",
        header: "Paid",
        cell: ({ row }) => {
          const gift = row.original;
          return (
            <span className="tabular-nums">
              {gift.amount !== null && gift.currency
                ? formatMoney(gift.amount, gift.currency)
                : "—"}
              {gift.paidAt && (
                <span className="block text-(--fr-text-muted) text-[11px]">
                  {formatDate(gift.paidAt)}
                </span>
              )}
            </span>
          );
        },
      }),
      giftCol.accessor((row) => row.buyerEmail ?? "", {
        id: "from",
        header: "From",
        cell: ({ row }) => (
          <span className="text-(--fr-text-muted)">
            {row.original.buyerEmail ?? "—"}
          </span>
        ),
      }),
      giftCol.accessor((row) => row.workspace?.name ?? "", {
        id: "workspace",
        header: "Workspace",
        cell: ({ row }) => (
          <span className="text-(--fr-text-muted)">
            {row.original.workspace?.name ?? "—"}
          </span>
        ),
      }),
      giftCol.accessor((row) => row.endsAt ?? "", {
        id: "ends",
        header: "Ends",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {row.original.endsAt ? formatDate(row.original.endsAt) : "—"}
          </span>
        ),
      }),
    ],
    [],
  );

  const counts = list.data?.counts;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar title="Gifts" total={list.data?.total} />
      <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
        <div className="grid gap-4">
          {counts && (
            <dl
              className="grid grid-cols-2 gap-3 lg:grid-cols-4"
              aria-label="Gifts in all"
            >
              {(
                [
                  ["Sold", counts.sold, "text-foreground"],
                  [
                    "Redeemed",
                    counts.redeemed,
                    counts.redeemed > 0 ? "text-tint" : "text-foreground",
                  ],
                  [
                    "Not redeemed",
                    counts.unredeemed,
                    counts.unredeemed > 0
                      ? "text-(--fr-warning)"
                      : "text-foreground",
                  ],
                  ["Refunded", counts.refunded, "text-foreground"],
                ] as const
              ).map(([label, value, tone]) => (
                <div
                  key={label}
                  data-slot="kpi-card"
                  className="grid gap-1 rounded-lg border border-border bg-panel p-4"
                >
                  <dt className="truncate font-medium text-(--fr-text-muted) text-[12px]">
                    {label}
                  </dt>
                  <dd
                    className={`font-semibold text-[22px] leading-tight tracking-tight tabular-nums ${tone}`}
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {list.isError ? (
            <QueryError error={list.error} retry={() => list.refetch()} />
          ) : (
            <DataTable
              data={list.data?.gifts ?? []}
              columns={columns}
              getRowId={(gift) => gift.id}
              ariaLabel="Gifts"
              searchPlaceholder="Search by email or plan…"
              searchLabel="Search by email or plan"
              searchValue={queryInput}
              onSearchChange={setQueryInput}
              loading={list.isPending || list.isFetching}
              manualPagination={
                list.data
                  ? {
                      page: list.data.page,
                      total: list.data.total,
                      pageSize: list.data.pageSize,
                      onPageChange: (page) =>
                        void navigate({
                          search: (prev) => ({ ...prev, page }),
                        }),
                    }
                  : undefined
              }
              emptyState={
                <EmptyState
                  icon={<Gift className="size-5" />}
                  title={search.q ? "No gifts match." : "No gifts sold yet."}
                  description={
                    search.q
                      ? `No gifts matched “${search.q}”.`
                      : "Gifts are bought from /gift once a payment provider is set up."
                  }
                />
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
