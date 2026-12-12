/*
 * Admin → Store → Licenses (PRD 150, part A): every license key the store
 * has issued, newest first, searched by key, product or buyer and filtered
 * by status, all in the URL. A key opens its page, with its activations.
 * The read-only demo account reads other people's keys cut to their last
 * group; the server does that. Part B: the plans that give a workspace a
 * key, above the list, and plans' keys in it with their workspace.
 */
import {
  type AdminLicenseRow,
  type LicenseStatus,
  licenseStatuses,
  licenseStatusLabels,
} from "@repo/contracts";
import {
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
  EmptyState as UiEmptyState,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { QueryError } from "../../components/query-state";
import { ListToolbar } from "../admin/list";
import { StoreTabs } from "../store/admin/shared";
import { LicensePlansCard } from "./plan-setting";
import { adminLicensesOptions } from "./queries";
import {
  activationsText,
  expiryText,
  KeyText,
  LicenseStatusBadge,
  licenseDay,
} from "./shared";

function EmptyState() {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <KeyRound className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        No license keys yet
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        Turn on Issue a license key on a download or bundle in Products, and
        each sale makes one key per copy. Tick a plan above, and each workspace
        on it gets one. Your app checks them with the license API.
      </p>
    </div>
  );
}

const licenseCol = createDataTableColumnHelper<AdminLicenseRow>();

export default function AdminLicensesPage() {
  const search = useSearch({ from: "/admin/store/licenses" });
  const navigate = useNavigate({ from: "/admin/store/licenses" });
  const [queryInput, setQueryInput] = useState(search.q ?? "");
  const page = search.page ?? 1;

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

  const query = useQuery(
    adminLicensesOptions({ q: search.q, status: search.status, page }),
  );
  const data = query.data;
  const filtered = !!(search.q || search.status);
  const empty = data && data.counts.all === 0 && !search.q;

  const columns = useMemo(
    () => [
      licenseCol.accessor("key", {
        header: "Key",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="grid min-w-0 max-w-80 gap-0.5">
              <Link
                to="/admin/store/licenses/$licenseId"
                params={{ licenseId: item.id }}
                onClick={(event) => event.stopPropagation()}
                className="truncate outline-none hover:underline focus-visible:underline"
              >
                <KeyText value={item.key} />
              </Link>
              <span className="truncate text-(--fr-text-muted) text-[11px]">
                {item.order
                  ? `${item.product.title} · #${item.order.number}`
                  : `${item.product.title} plan`}
              </span>
            </span>
          );
        },
      }),
      licenseCol.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="grid justify-items-start gap-0.5">
              <LicenseStatusBadge status={item.status} />
              <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px]">
                {expiryText(item.expiresAt, item.source === "plan")}
              </span>
            </span>
          );
        },
      }),
      licenseCol.accessor(
        (item) =>
          item.organization?.name ??
          item.buyer.name ??
          item.buyer.email ??
          "A guest",
        {
          id: "buyer",
          header: "Buyer",
          cell: ({ row }) => {
            const item = row.original;
            return item.organization ? (
              <span className="grid min-w-0 max-w-56">
                <span className="truncate text-foreground">
                  {item.organization.name}
                </span>
                <span className="truncate text-(--fr-text-muted) text-[11px]">
                  Workspace
                </span>
              </span>
            ) : (
              <span className="grid min-w-0 max-w-56">
                <span className="truncate text-foreground">
                  {item.buyer.name ?? item.buyer.email ?? "A guest"}
                </span>
                {item.buyer.name && item.buyer.email && (
                  <span className="truncate text-(--fr-text-muted) text-[11px]">
                    {item.buyer.email}
                  </span>
                )}
              </span>
            );
          },
        },
      ),
      licenseCol.accessor((item) => item.activations.used, {
        id: "activations",
        header: "Activations",
        cell: ({ row }) => (
          <span className="block whitespace-nowrap text-right tabular-nums">
            {activationsText(row.original.activations)}
          </span>
        ),
      }),
      licenseCol.accessor("createdAt", {
        header: "Issued",
        cell: (info) => (
          <span className="block whitespace-nowrap text-right text-(--fr-text-muted) tabular-nums">
            {licenseDay(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Store" total={data?.counts.all} titleOnPhones={false}>
        <StoreTabs current="/admin/store/licenses" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
        <div className="grid gap-4">
          <LicensePlansCard />
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : empty ? (
            <EmptyState />
          ) : (
            <DataTable
              data={data?.items ?? []}
              columns={columns}
              getRowId={(row) => row.id}
              ariaLabel="License keys"
              searchPlaceholder="Search license keys…"
              searchLabel="Search license keys"
              searchValue={queryInput}
              onSearchChange={setQueryInput}
              loading={query.isPending || query.isFetching}
              manualPagination={
                data
                  ? {
                      page,
                      total: data.total,
                      pageSize: data.pageSize,
                      onPageChange: (next) =>
                        void navigate({
                          search: (prev) => ({
                            ...prev,
                            page: next > 1 ? next : undefined,
                          }),
                        }),
                    }
                  : undefined
              }
              toolbar={
                data ? (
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
                            value === "all"
                              ? undefined
                              : (value as LicenseStatus),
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
                    {licenseStatuses.map((status) => (
                      <SegmentedItem
                        key={status}
                        value={status}
                        className="px-2.5"
                      >
                        {licenseStatusLabels[status]}{" "}
                        <span className="tabular-nums opacity-70">
                          {data.counts[status]}
                        </span>
                      </SegmentedItem>
                    ))}
                  </Segmented>
                ) : null
              }
              onRowClick={(row) =>
                void navigate({
                  to: "/admin/store/licenses/$licenseId",
                  params: { licenseId: row.id },
                })
              }
              emptyState={
                <UiEmptyState
                  icon={<KeyRound className="size-5" />}
                  title={
                    filtered
                      ? "No license key matches."
                      : "No license keys here yet."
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
