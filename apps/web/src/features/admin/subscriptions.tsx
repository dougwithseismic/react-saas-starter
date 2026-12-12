import {
  type CancellationFeedbackItem,
  cancelReasonLabels,
  type DunningNoticeItem,
  plans,
} from "@repo/contracts";
import {
  Badge,
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  SettingsCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { MailWarning, ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { formatDate, formatMoney } from "../billing/copy";
import { EmptyRow, ListToolbar, Pager } from "./list";
import { retentionReportOptions, subscriptionsOptions } from "./queries";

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

const outcomeLabels: Record<
  CancellationFeedbackItem["outcome"],
  { label: string; variant: "success" | "tint" | "destructive" }
> = {
  paused: { label: "Paused 1 mo", variant: "tint" },
  kept: { label: "Kept plan", variant: "success" },
  proceeded_to_cancel: { label: "Cancelled", variant: "destructive" },
};

const dunningStatusBadge: Record<
  DunningNoticeItem["status"],
  { label: string; variant: "neutral" | "success" | "warning" | "destructive" }
> = {
  pending: { label: "Scheduled", variant: "warning" },
  sent: { label: "Sent", variant: "success" },
  cancelled: { label: "Recovered", variant: "neutral" },
  failed: { label: "Failed", variant: "destructive" },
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

const feedbackCol = createDataTableColumnHelper<CancellationFeedbackItem>();
const dunningCol = createDataTableColumnHelper<DunningNoticeItem>();

function RetentionPanel() {
  const report = useQuery(retentionReportOptions);

  const feedbackColumns = useMemo(
    () => [
      feedbackCol.accessor("organizationName", {
        header: "Organisation",
        cell: (info) => (
          <span className="font-medium text-foreground">{info.getValue()}</span>
        ),
      }),
      feedbackCol.accessor("plan", {
        header: "Plan",
        cell: (info) => {
          const id = info.getValue();
          return id in plans ? plans[id as keyof typeof plans].name : id;
        },
      }),
      feedbackCol.accessor("reason", {
        header: "Reason",
        cell: (info) => cancelReasonLabels[info.getValue()] ?? info.getValue(),
      }),
      feedbackCol.accessor("outcome", {
        header: "Outcome",
        cell: (info) => {
          const badge = outcomeLabels[info.getValue()];
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
      feedbackCol.accessor("monthlyValue", {
        header: "Monthly value",
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatMoney(row.original.monthlyValue, row.original.currency)}
          </span>
        ),
      }),
      feedbackCol.accessor("comment", {
        header: "Note",
        enableSorting: false,
        cell: (info) => {
          const note = info.getValue();
          return note ? (
            <span
              className="block max-w-[240px] truncate text-(--fr-text-muted)"
              title={note}
            >
              {note}
            </span>
          ) : (
            <span className="text-(--fr-text-muted)">—</span>
          );
        },
      }),
      feedbackCol.accessor("createdAt", {
        header: "Date",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {formatDate(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  const dunningColumns = useMemo(
    () => [
      dunningCol.accessor("organizationName", {
        header: "Organisation",
        cell: (info) => (
          <span className="font-medium text-foreground">{info.getValue()}</span>
        ),
      }),
      dunningCol.accessor("step", {
        header: "Step",
        cell: (info) =>
          `Day ${info.getValue() === 1 ? 0 : info.getValue() === 2 ? 3 : 7} (Step ${info.getValue()}/3)`,
      }),
      dunningCol.accessor("amountDue", {
        header: "Amount due",
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatMoney(row.original.amountDue, row.original.currency)}
          </span>
        ),
      }),
      dunningCol.accessor("status", {
        header: "Status",
        cell: (info) => {
          const badge = dunningStatusBadge[info.getValue()];
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
      dunningCol.accessor("dueAt", {
        header: "Due",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {formatDate(info.getValue())}
          </span>
        ),
      }),
      dunningCol.accessor("sentAt", {
        header: "Sent",
        cell: (info) => {
          const at = info.getValue();
          return (
            <span className="text-(--fr-text-muted)">
              {at ? formatDate(at) : "—"}
            </span>
          );
        },
      }),
    ],
    [],
  );

  if (report.isPending)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  if (report.isError)
    return (
      <div className="p-5">
        <QueryError error={report.error} retry={() => report.refetch()} />
      </div>
    );

  const data = report.data;

  return (
    <div className="grid gap-5 p-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-(--fr-card-border) bg-card p-3.5">
          <p className="text-[12px] text-(--fr-text-muted)">Exit surveys</p>
          <p className="mt-1 font-semibold text-[22px] text-foreground tabular-nums">
            {data.surveys}
          </p>
        </div>
        <div className="rounded-xl border border-(--fr-card-border) bg-card p-3.5">
          <p className="text-[12px] text-(--fr-text-muted)">Save rate</p>
          <p className="mt-1 font-semibold text-[22px] text-foreground tabular-nums">
            {data.saveRate}%
          </p>
          <p className="text-[11px] text-(--fr-text-muted)">
            {data.paused} paused · {data.kept} kept
          </p>
        </div>
        <div className="rounded-xl border border-(--fr-card-border) bg-card p-3.5">
          <p className="text-[12px] text-(--fr-text-muted)">Saved MRR</p>
          <p className="mt-1 font-semibold text-[22px] text-foreground tabular-nums">
            {formatMoney(data.savedMonthlyMinor, data.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-(--fr-card-border) bg-card p-3.5">
          <p className="text-[12px] text-(--fr-text-muted)">
            Active dunning invoices
          </p>
          <p className="mt-1 font-semibold text-[22px] text-foreground tabular-nums">
            {data.activeDunning}
          </p>
        </div>
      </div>

      <SettingsCard
        title="Cancellation feedback & save offers"
        description="Exit survey responses from the cancel-or-pause flow on each workspace's Billing tab."
      >
        {data.recentFeedback.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck aria-hidden className="size-5" />}
            title="No exit surveys yet"
            description="When a workspace manager opens Cancel or pause on Billing, their reason and outcome appear here."
          />
        ) : (
          <DataTable
            columns={feedbackColumns}
            data={data.recentFeedback}
            searchPlaceholder="Search exit feedback…"
          />
        )}
      </SettingsCard>

      <SettingsCard
        title="Failed-payment dunning sequence"
        description="Automated Day 0, Day 3 and Day 7 payment reminders scheduled on invoice.payment_failed and cancelled automatically on recovery."
      >
        {data.recentDunning.length === 0 ? (
          <EmptyState
            icon={<MailWarning aria-hidden className="size-5" />}
            title="No dunning notices yet"
            description="When Stripe reports a failed renewal invoice, its three reminder steps are queued here."
          />
        ) : (
          <DataTable
            columns={dunningColumns}
            data={data.recentDunning}
            searchPlaceholder="Search dunning notices…"
          />
        )}
      </SettingsCard>
    </div>
  );
}

export default function AdminSubscriptionsPage() {
  const search = useSearch({ from: "/admin/subscriptions" });
  const navigate = useNavigate({ from: "/admin/subscriptions" });
  const tab = search.tab ?? "subscriptions";
  const list = useQuery({
    ...subscriptionsOptions(search),
    enabled: tab === "subscriptions",
  });
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Subscriptions"
        total={tab === "subscriptions" ? list.data?.total : undefined}
        search={tab === "subscriptions" ? search.q : undefined}
        searchLabel={
          tab === "subscriptions"
            ? "Search by organisation, plan or status"
            : undefined
        }
        onSearch={
          tab === "subscriptions"
            ? (q) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    q: q || undefined,
                    page: undefined,
                  }),
                })
            : undefined
        }
      />
      <div className="border-(--fr-card-border) border-b px-5 pt-2 pb-2">
        <Tabs
          value={tab}
          onValueChange={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                tab: next === "subscriptions" ? undefined : "retention",
              }),
            })
          }
        >
          <TabsList className="justify-start gap-1">
            <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
            <TabsTrigger value="retention">Retention & dunning</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {tab === "retention" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <RetentionPanel />
        </div>
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
