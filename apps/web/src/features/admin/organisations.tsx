import { type AdminOrganisation, isSampleData, plans } from "@repo/contracts";
import {
  Badge,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  PanelSection,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Building2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { formatDate } from "../billing/copy";
import { FirstTouchSection } from "./first-touch";
import { Fact, Inspector, ListToolbar } from "./list";
import { organisationsOptions } from "./queries";
import { SubscriptionStatus } from "./subscriptions";

const orgCol = createDataTableColumnHelper<AdminOrganisation>();

export default function AdminOrganisationsPage() {
  const search = useSearch({ from: "/admin/organisations" });
  const navigate = useNavigate({ from: "/admin/organisations" });
  const list = useQuery(organisationsOptions(search));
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
      orgCol.accessor("name", {
        header: "Name",
        cell: ({ row }) => {
          const organisation = row.original;
          return (
            <span className="inline-flex items-center font-[550] text-foreground">
              {organisation.name}
              {isSampleData(organisation.id) && (
                <SampleDataBadge className="ml-2" />
              )}
            </span>
          );
        },
      }),
      orgCol.accessor("slug", {
        header: "Address",
        cell: (info) => (
          <span className="font-mono text-(--fr-text-muted) text-[12px]">
            {info.getValue()}
          </span>
        ),
      }),
      orgCol.accessor("members", {
        header: "Members",
        cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
      }),
      orgCol.accessor((row) => row.plan ?? "free", {
        id: "plan",
        header: "Plan",
        cell: ({ row }) => {
          const organisation = row.original;
          return (
            <span className="flex items-center gap-2">
              <Badge variant="outline">
                {organisation.plan ? plans[organisation.plan].name : "Free"}
              </Badge>
              {organisation.subscriptionStatus && (
                <SubscriptionStatus status={organisation.subscriptionStatus} />
              )}
            </span>
          );
        },
      }),
      orgCol.accessor("createdAt", {
        header: "Created",
        cell: (info) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {formatDate(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  const selected = list.data?.organisations.find(
    (organisation) => organisation.id === search.selected,
  );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar title="Organisations" total={list.data?.total} />
        <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
          <div className="grid gap-4">
            {list.isError ? (
              <QueryError error={list.error} retry={() => list.refetch()} />
            ) : (
              <DataTable
                data={list.data?.organisations ?? []}
                columns={columns}
                getRowId={(organisation) => organisation.id}
                ariaLabel="Organisations"
                searchPlaceholder="Search organisations…"
                searchLabel="Search organisations"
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
                onRowClick={(organisation) =>
                  void navigate({
                    search: (prev) => ({ ...prev, selected: organisation.id }),
                  })
                }
                isRowSelected={(organisation) =>
                  search.selected === organisation.id
                }
                emptyState={
                  <EmptyState
                    icon={<Building2 className="size-5" />}
                    title="No organisations match."
                    description={
                      search.q
                        ? `No organisations matched “${search.q}”.`
                        : "Organisations appear here as teams create workspaces."
                    }
                  />
                }
              />
            )}
          </div>
        </div>
      </div>
      {selected && (
        <Inspector
          title={selected.name}
          onClose={() =>
            void navigate({
              search: (prev) => ({ ...prev, selected: undefined }),
            })
          }
        >
          <PanelSection title="Details">
            <Fact label="Address">{selected.slug}</Fact>
            <Fact label="Members">{selected.members}</Fact>
            <Fact label="Created">{formatDate(selected.createdAt)}</Fact>
          </PanelSection>
          <PanelSection title="Billing">
            <Fact label="Plan">
              {selected.plan ? plans[selected.plan].name : "Free"}
            </Fact>
            <Fact label="Status">
              {selected.subscriptionStatus ? (
                <SubscriptionStatus status={selected.subscriptionStatus} />
              ) : (
                "No subscription"
              )}
            </Fact>
            <p className="pt-1.25 pl-2.5 text-muted-foreground leading-[1.6]">
              Plans change through your payment provider. Its webhooks update
              what you see here.
            </p>
          </PanelSection>
          <FirstTouchSection subject={{ organizationId: selected.id }} />
        </Inspector>
      )}
    </div>
  );
}
