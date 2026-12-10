/*
 * Admin → Store → Licenses (PRD 150, part A): every license key the store
 * has issued, newest first, searched by key, product or buyer and filtered
 * by status, all in the URL. A key opens its page, with its activations.
 * The read-only demo account reads other people's keys cut to their last
 * group; the server does that. Part B: the plans that give a workspace a
 * key, above the list, and plans' keys in it with their workspace.
 */
import {
  type LicenseStatus,
  licenseStatuses,
  licenseStatusLabels,
} from "@repo/contracts";
import {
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
import { KeyRound } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { ClickableRow, EmptyRow, ListToolbar, Pager } from "../admin/list";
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

export default function AdminLicensesPage() {
  const search = useSearch({ from: "/admin/store/licenses" });
  const navigate = useNavigate({ from: "/admin/store/licenses" });
  const page = search.page ?? 1;
  const query = useQuery(
    adminLicensesOptions({ q: search.q, status: search.status, page }),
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
        searchLabel="Search license keys"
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
        <StoreTabs current="/admin/store/licenses" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="px-5 pt-4">
          <LicensePlansCard />
        </div>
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
                        value === "all" ? undefined : (value as LicenseStatus),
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
                  <SegmentedItem key={status} value={status} className="px-2.5">
                    {licenseStatusLabels[status]}{" "}
                    <span className="tabular-nums opacity-70">
                      {data.counts[status]}
                    </span>
                  </SegmentedItem>
                ))}
              </Segmented>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="max-md:hidden">Buyer</TableHead>
                  <TableHead className="text-right max-lg:hidden">
                    Activations
                  </TableHead>
                  <TableHead className="text-right max-sm:hidden">
                    Issued
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.length === 0 ? (
                  <EmptyRow columns={5}>
                    {filtered
                      ? "No license key matches."
                      : "No license keys here yet."}
                  </EmptyRow>
                ) : (
                  data.items.map((row) => (
                    <ClickableRow
                      key={row.id}
                      onActivate={() =>
                        void navigate({
                          to: "/admin/store/licenses/$licenseId",
                          params: { licenseId: row.id },
                        })
                      }
                    >
                      <TableCell className="max-w-0 w-[42%]">
                        <span className="grid min-w-0 gap-0.5">
                          <Link
                            to="/admin/store/licenses/$licenseId"
                            params={{ licenseId: row.id }}
                            className="truncate outline-none hover:underline focus-visible:underline"
                          >
                            <KeyText value={row.key} />
                          </Link>
                          <span className="truncate text-(--fr-text-muted) text-[11px]">
                            {row.order
                              ? `${row.product.title} · #${row.order.number}`
                              : `${row.product.title} plan`}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="grid justify-items-start gap-0.5">
                          <LicenseStatusBadge status={row.status} />
                          <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px]">
                            {expiryText(row.expiresAt, row.source === "plan")}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="max-w-0 max-md:hidden">
                        {row.organization ? (
                          <span className="grid min-w-0">
                            <span className="truncate text-foreground">
                              {row.organization.name}
                            </span>
                            <span className="truncate text-(--fr-text-muted) text-[11px]">
                              Workspace
                            </span>
                          </span>
                        ) : (
                          <span className="grid min-w-0">
                            <span className="truncate text-foreground">
                              {row.buyer.name ?? row.buyer.email ?? "A guest"}
                            </span>
                            {row.buyer.name && row.buyer.email && (
                              <span className="truncate text-(--fr-text-muted) text-[11px]">
                                {row.buyer.email}
                              </span>
                            )}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums max-lg:hidden">
                        {activationsText(row.activations)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right text-(--fr-text-muted) max-sm:hidden">
                        {licenseDay(row.createdAt)}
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
