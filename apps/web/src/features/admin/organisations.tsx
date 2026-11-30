import { isSampleData, plans } from "@repo/contracts";
import {
  PanelSection,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { formatDate } from "../billing/copy";
import { FirstTouchSection } from "./first-touch";
import {
  EmptyRow,
  Fact,
  Inspector,
  ListToolbar,
  Pager,
  SelectableRow,
} from "./list";
import { organisationsOptions } from "./queries";
import { SubscriptionStatus } from "./subscriptions";

export default function AdminOrganisationsPage() {
  const search = useSearch({ from: "/admin/organisations" });
  const navigate = useNavigate({ from: "/admin/organisations" });
  const list = useQuery(organisationsOptions(search));
  const selected = list.data?.organisations.find(
    (organisation) => organisation.id === search.selected,
  );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar
          title="Organisations"
          total={list.data?.total}
          search={search.q}
          onSearch={(q) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                q: q || undefined,
                page: undefined,
              }),
            })
          }
        />
        <div className="min-h-0 flex-1 overflow-auto">
          {list.isError ? (
            <div className="p-5">
              <QueryError error={list.error} retry={() => list.refetch()} />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="max-md:hidden">Address</TableHead>
                  <TableHead>Members</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="max-md:hidden">Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data?.organisations.length === 0 && (
                  <EmptyRow columns={5}>No organisations match.</EmptyRow>
                )}
                {list.data?.organisations.map((organisation) => (
                  <SelectableRow
                    key={organisation.id}
                    selected={search.selected === organisation.id}
                    onSelect={() =>
                      void navigate({
                        search: (prev) => ({
                          ...prev,
                          selected: organisation.id,
                        }),
                      })
                    }
                  >
                    <TableCell>
                      {organisation.name}
                      {isSampleData(organisation.id) && (
                        <SampleDataBadge className="ml-2" />
                      )}
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {organisation.slug}
                    </TableCell>
                    <TableCell>{organisation.members}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        {organisation.plan
                          ? plans[organisation.plan].name
                          : "Free"}
                        {organisation.subscriptionStatus && (
                          <SubscriptionStatus
                            status={organisation.subscriptionStatus}
                          />
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {formatDate(organisation.createdAt)}
                    </TableCell>
                  </SelectableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        {list.data && (
          <Pager
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={(page) =>
              void navigate({ search: (prev) => ({ ...prev, page }) })
            }
          />
        )}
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
              Plans change through Stripe. Its webhook updates what you see
              here.
            </p>
          </PanelSection>
          <FirstTouchSection subject={{ organizationId: selected.id }} />
        </Inspector>
      )}
    </div>
  );
}
