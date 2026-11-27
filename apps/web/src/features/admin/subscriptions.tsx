import { plans } from "@repo/contracts";
import {
  Badge,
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
import { formatDate } from "../billing/copy";
import { EmptyRow, ListToolbar, Pager } from "./list";
import { subscriptionsOptions } from "./queries";

const statusLabels: Record<string, string> = {
  active: "Active",
  trialing: "Trialling",
  past_due: "Payment failing",
  unpaid: "Unpaid",
  canceled: "Cancelled",
  incomplete: "Incomplete",
  incomplete_expired: "Expired",
  paused: "Paused",
};

export function SubscriptionStatus({ status }: { status: string }) {
  const variant =
    status === "active" || status === "trialing"
      ? "tint"
      : status === "past_due" || status === "unpaid"
        ? "warning"
        : "neutral";
  return <Badge variant={variant}>{statusLabels[status] ?? status}</Badge>;
}

export default function AdminSubscriptionsPage() {
  const search = useSearch({ from: "/admin/subscriptions" });
  const navigate = useNavigate({ from: "/admin/subscriptions" });
  const list = useQuery(subscriptionsOptions(search));
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Subscriptions"
        total={list.data?.total}
        search={search.q}
        searchLabel="Search by organisation, plan or status"
        onSearch={(q) =>
          void navigate({
            search: (prev) => ({ ...prev, q: q || undefined, page: undefined }),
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
                <TableHead>Organisation</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="max-md:hidden">Period ends</TableHead>
                <TableHead className="max-md:hidden">Started</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data?.subscriptions.length === 0 && (
                <EmptyRow columns={5}>No subscriptions yet.</EmptyRow>
              )}
              {list.data?.subscriptions.map((subscription) => (
                <TableRow key={subscription.id}>
                  <TableCell>{subscription.organisationName}</TableCell>
                  <TableCell>
                    {subscription.plan
                      ? plans[subscription.plan].name
                      : "Unknown price"}
                  </TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <SubscriptionStatus status={subscription.status} />
                      {subscription.cancelAtPeriodEnd && (
                        <Badge variant="neutral">Cancels</Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    {subscription.currentPeriodEnd
                      ? formatDate(subscription.currentPeriodEnd)
                      : "—"}
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    {formatDate(subscription.createdAt)}
                  </TableCell>
                </TableRow>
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
  );
}
