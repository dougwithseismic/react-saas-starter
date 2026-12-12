import {
  type AdminSubscription,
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
  KpiCard,
  KpiGrid,
  SettingsCard,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { CreditCard, MailWarning, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { formatDate, formatMoney } from "../billing/copy";
import { ListToolbar } from "./list";
import { retentionReportOptions, subscriptionsOptions } from "./queries";
import { PaymentProvidersPanel } from "./subscriptions-providers";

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

const subscriptionCol = createDataTableColumnHelper<AdminSubscription>();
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
    <div className="grid gap-5 p-5 max-sm:p-3">
      <KpiGrid columns={4}>
        <KpiCard label="Exit surveys" value={data.surveys} />
        <KpiCard
          label="Save rate"
          value={`${data.saveRate}%`}
          hint={`${data.paused} paused · ${data.kept} kept`}
          tone={data.saveRate > 0 ? "success" : "default"}
        />
        <KpiCard
          label="Saved MRR"
          value={formatMoney(data.savedMonthlyMinor, data.currency)}
          tone={data.savedMonthlyMinor > 0 ? "tint" : "default"}
        />
        <KpiCard
          label="Active dunning invoices"
          value={data.activeDunning}
          tone={data.activeDunning > 0 ? "warning" : "default"}
        />
      </KpiGrid>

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
        description="Automated Day 0, Day 3 and Day 7 payment reminders scheduled on failed renewal payments and cancelled automatically on recovery."
      >
        {data.recentDunning.length === 0 ? (
          <EmptyState
            icon={<MailWarning aria-hidden className="size-5" />}
            title="No dunning notices yet"
            description="When your payment provider reports a failed renewal, its three reminder steps are queued here."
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
  const [queryInput, setQueryInput] = useState(search.q ?? "");

  useEffect(() => {
    setQueryInput(search.q ?? "");
  }, [search.q]);

  useEffect(() => {
    if (tab !== "subscriptions") return;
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
  }, [queryInput, search.q, navigate, tab]);

  const subscriptionColumns = useMemo(
    () => [
      subscriptionCol.accessor("organisationName", {
        header: "Organisation",
        cell: (info) => (
          <span className="font-[550] text-foreground">{info.getValue()}</span>
        ),
      }),
      subscriptionCol.accessor((row) => row.plan ?? "unknown", {
        id: "plan",
        header: "Plan",
        cell: ({ row }) => {
          const subscription = row.original;
          return (
            <Badge variant="outline">
              {subscription.plan
                ? plans[subscription.plan].name
                : "Unknown price"}
            </Badge>
          );
        },
      }),
      subscriptionCol.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const subscription = row.original;
          return (
            <span className="flex items-center gap-2">
              <SubscriptionStatus status={subscription.status} />
              {subscription.cancelAtPeriodEnd && (
                <Badge variant="neutral">Cancels</Badge>
              )}
            </span>
          );
        },
      }),
      subscriptionCol.accessor("currentPeriodEnd", {
        header: "Period ends",
        cell: (info) => {
          const end = info.getValue();
          return (
            <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
              {end ? formatDate(end) : "—"}
            </span>
          );
        },
      }),
      subscriptionCol.accessor("createdAt", {
        header: "Started",
        cell: (info) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {formatDate(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Subscriptions"
        total={tab === "subscriptions" ? list.data?.total : undefined}
      />
      <div className="border-(--fr-card-border) border-b px-5 pt-2 pb-2">
        <Tabs
          value={tab}
          onValueChange={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                tab:
                  next === "subscriptions"
                    ? undefined
                    : next === "providers"
                      ? "providers"
                      : "retention",
              }),
            })
          }
        >
          <TabsList className="justify-start gap-1">
            <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
            <TabsTrigger value="retention">Retention & dunning</TabsTrigger>
            <TabsTrigger value="providers">Payment providers</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {tab === "retention" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <RetentionPanel />
        </div>
      ) : tab === "providers" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <PaymentProvidersPanel />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
          <div className="grid gap-4">
            {list.isError ? (
              <QueryError error={list.error} retry={() => list.refetch()} />
            ) : (
              <DataTable
                data={list.data?.subscriptions ?? []}
                columns={subscriptionColumns}
                getRowId={(subscription) => subscription.id}
                ariaLabel="Subscriptions"
                searchPlaceholder="Search by organisation, plan or status…"
                searchLabel="Search by organisation, plan or status"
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
                    icon={<CreditCard className="size-5" />}
                    title={
                      search.q
                        ? "No subscriptions match."
                        : "No subscriptions yet."
                    }
                    description={
                      search.q
                        ? `No subscriptions matched “${search.q}”.`
                        : "Workspace subscriptions appear here automatically via payment provider webhooks."
                    }
                  />
                }
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
