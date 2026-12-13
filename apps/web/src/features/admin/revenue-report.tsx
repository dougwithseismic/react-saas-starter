/*
 * Admin → Analytics → Revenue (PRD 127): monthly recurring revenue from the
 * subscriptions Stripe's webhook wrote, its movements by month and by plan,
 * what else was paid less refunds, why subscribers cancelled and the latest
 * movements. Every number comes from the server; a read-only account gets
 * no customer's name. The window, the plan and the currency are in the URL.
 */
import {
  cancellationReasons,
  formatPrice,
  isReadOnly,
  type MrrMovement,
  mrrMovementLabels,
  type RevenueReport,
  type RevenueWindow,
  sampleDataCopy,
} from "@repo/contracts";
import {
  Alert,
  ChartLegend,
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
  ShareBar,
  Sparkline,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { revenueOptions } from "../analytics/queries";
import { sessionOptions } from "../auth/queries";
import { count, percent, plural, shortDay } from "../experiments/queries";
import { Tile } from "./list";

const all = "all";

/** `2026-11` as "Nov 2026". */
const monthName = (month: string, year = true) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
/** A date as "6 Dec 2026". */
const longDay = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** MRR that came (+) or went (−); a dash for none. */
function Moved({
  amount,
  currency,
  sign,
}: {
  amount: number;
  currency: string;
  sign: "+" | "−";
}) {
  return amount === 0 ? (
    <span className="text-(--fr-text-muted)">—</span>
  ) : (
    `${sign}${formatPrice(amount, currency)}`
  );
}
const signedMoney = (amount: number, currency: string) =>
  amount === 0
    ? formatPrice(0, currency)
    : `${amount > 0 ? "+" : "−"}${formatPrice(Math.abs(amount), currency)}`;

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-border border-t">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">{title}</h2>
        {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      </div>
      <div className="px-5 pb-5">{children}</div>
    </section>
  );
}

function Headline({ data }: { data: RevenueReport }) {
  const { now, currency, churn } = data;
  const month = data.series.at(-1);
  const labels = data.series.map((row) => monthName(row.month));
  const extras = [
    now.trials.count
      ? `${plural(now.trials.count, "trial")} would add ${formatPrice(now.trials.mrr, currency)}`
      : null,
    now.pastDue.count
      ? `${formatPrice(now.pastDue.mrr, currency)} is past due`
      : null,
  ].filter(Boolean);
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="MRR"
        value={formatPrice(now.mrr, currency)}
        hint={
          month
            ? `${signedMoney(month.net, currency)} so far this month`
            : undefined
        }
      >
        <Sparkline
          label="MRR as each month ended"
          values={data.series.map((row) => row.mrr)}
          labels={labels}
          format={(value) => formatPrice(Math.round(value), currency)}
          partial
        />
      </Tile>
      <Tile
        label="ARR"
        value={formatPrice(now.arr, currency)}
        hint="MRR times twelve"
      />
      <Tile
        label="Paying customers"
        value={count(now.customers)}
        hint={
          extras.length
            ? extras.join(" · ")
            : now.customers
              ? `${formatPrice(Math.round(now.mrr / now.customers), currency)} a month each, on average`
              : "Workspaces with a paid subscription"
        }
      >
        <Sparkline
          label="Paying customers as each month ended"
          values={data.series.map((row) => row.customers)}
          labels={labels}
          format={count}
          neutral
          partial
        />
      </Tile>
      <Tile
        label={churn ? `Churned in ${monthName(churn.month, false)}` : "Churn"}
        value={churn && churn.rate !== null ? percent(churn.rate) : "—"}
        hint={
          churn?.incomplete
            ? "Not known: a subscription paying that month has no price on record"
            : churn && churn.rate !== null
              ? `${formatPrice(churn.churned, currency)} of the ${formatPrice(churn.startMrr, currency)} the month began with`
              : "Of the MRR the last whole month began with"
        }
      />
    </div>
  );
}

function Trend({ data }: { data: RevenueReport }) {
  // With the year: the chart tells its points apart by their labels, and
  // 24 months hold each month's name twice.
  const x = (month: string) => monthName(month);
  const total = {
    id: "mrr",
    name: data.plan ? planName(data, data.plan) : "MRR",
    index: 0,
    points: data.series.map((row) => ({ x: x(row.month), y: row.mrr })),
  };
  // Each plan's own line beside the total, when there's more than one.
  const plans =
    data.plan || data.plans.length < 2
      ? []
      : data.plans.map((plan, index) => ({
          id: plan.plan,
          name: plan.name,
          index: index + 1,
          points: data.series.map((row) => ({
            x: x(row.month),
            y: row.plans.find((each) => each.plan === plan.plan)?.mrr ?? 0,
          })),
        }));
  const series = [total, ...plans];
  return (
    <div className="grid gap-2">
      <TrendChart
        label={`MRR as each month ended, last ${data.months} months`}
        series={series}
        format={(value) => formatPrice(Math.round(value), data.currency)}
        height={220}
        partial
      />
      {series.length > 1 && <ChartLegend items={series} />}
    </div>
  );
}

const planName = (data: RevenueReport, plan: string | null) =>
  data.plans.find((each) => each.plan === plan)?.name ?? plan ?? "—";

type SeriesRow = RevenueReport["series"][number];
type PlanRow = RevenueReport["plans"][number];
type PaidRow = {
  id: string;
  label: string;
  partial: boolean;
  isTotal: boolean;
  plans: number;
  store: number;
  courses: number;
  gifts: number;
  total: number;
  newsletter: number;
};
type CancellationRow = RevenueReport["cancellations"]["reasons"][number];
type ChangeRow = RevenueReport["changes"][number] & { id: string };

const monthCol = createDataTableColumnHelper<SeriesRow>();
const planCol = createDataTableColumnHelper<PlanRow>();
const paidCol = createDataTableColumnHelper<PaidRow>();
const cancelCol = createDataTableColumnHelper<CancellationRow>();
const changeCol = createDataTableColumnHelper<ChangeRow>();

function Months({ data }: { data: RevenueReport }) {
  const { currency } = data;
  const rows = useMemo(() => [...data.series].reverse(), [data.series]);
  const columns = useMemo(
    () => [
      monthCol.accessor("month", {
        header: "Month",
        cell: ({ row }) => (
          <span className="text-foreground">
            {monthName(row.original.month)}
            {row.original.partial && (
              <span className="text-(--fr-text-muted)"> so far</span>
            )}
          </span>
        ),
      }),
      monthCol.accessor("new", {
        header: "New",
        meta: { className: "max-sm:hidden" },
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="+" />
          </span>
        ),
      }),
      monthCol.accessor("reactivation", {
        header: "Reactivated",
        meta: { className: "max-md:hidden" },
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="+" />
          </span>
        ),
      }),
      monthCol.accessor("expansion", {
        header: "Expansion",
        meta: { className: "max-md:hidden" },
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="+" />
          </span>
        ),
      }),
      monthCol.accessor("contraction", {
        header: "Contraction",
        meta: { className: "max-md:hidden" },
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="−" />
          </span>
        ),
      }),
      monthCol.accessor("churn", {
        header: "Churned",
        meta: { className: "max-sm:hidden" },
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="−" />
          </span>
        ),
      }),
      monthCol.accessor("net", {
        header: "Net",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {signedMoney(info.getValue(), currency)}
          </span>
        ),
      }),
      monthCol.accessor("mrr", {
        header: "MRR",
        cell: (info) => (
          <span className="block text-right text-foreground tabular-nums">
            {formatPrice(info.getValue(), currency)}
          </span>
        ),
      }),
    ],
    [currency],
  );
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.month}
      dense
      pageSize={24}
      hideFooterWhenSinglePage
      ariaLabel="MRR by month"
    />
  );
}

function Plans({ data }: { data: RevenueReport }) {
  const { currency } = data;
  const total = data.plans.reduce((sum, plan) => sum + plan.mrr, 0);
  const segments = data.plans.map((plan, index) => ({
    id: plan.plan,
    name: plan.name,
    value: plan.mrr,
    index: index + 1,
  }));
  const columns = useMemo(
    () => [
      planCol.accessor("name", {
        header: "Plan",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      planCol.accessor("subscriptions", {
        header: "Subscriptions",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      planCol.accessor("mrr", {
        header: "MRR",
        cell: (info) => (
          <span className="block text-right text-foreground tabular-nums">
            {formatPrice(info.getValue(), currency)}
          </span>
        ),
      }),
      planCol.accessor((row) => (total > 0 ? row.mrr / total : -1), {
        id: "share",
        header: "Share",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {total > 0 ? percent(row.original.mrr / total, 0) : "—"}
          </span>
        ),
      }),
      planCol.accessor((row) => row.new + row.reactivation, {
        id: "new",
        header: "New",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="+" />
          </span>
        ),
      }),
      planCol.accessor("expansion", {
        header: "Expansion",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="+" />
          </span>
        ),
      }),
      planCol.accessor("contraction", {
        header: "Contraction",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="−" />
          </span>
        ),
      }),
      planCol.accessor("churn", {
        header: "Churned",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            <Moved amount={info.getValue()} currency={currency} sign="−" />
          </span>
        ),
      }),
    ],
    [currency, total],
  );
  return (
    <div className="grid gap-3">
      {total > 0 && data.plans.length > 1 && (
        <div className="grid gap-2">
          <ShareBar segments={segments} aria-hidden />
          <ChartLegend items={segments.filter((each) => each.value > 0)} />
        </div>
      )}
      <DataTable
        data={data.plans}
        columns={columns}
        getRowId={(row) => row.plan}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="MRR by plan"
        emptyState={`No plan has had a paying subscription in ${data.currency} yet.`}
      />
    </div>
  );
}

const sumRevenue = (row: RevenueReport["totals"]["revenue"]) =>
  row.plans + row.store + row.courses + row.gifts;

function Paid({ data }: { data: RevenueReport }) {
  const { currency } = data;
  const none = sumRevenue(data.totals.revenue) === 0;
  const rows = useMemo<PaidRow[]>(() => {
    if (none) return [];
    const monthly: PaidRow[] = [...data.series].reverse().map((row) => ({
      id: row.month,
      label: monthName(row.month),
      partial: row.partial,
      isTotal: false,
      plans: row.revenue.plans,
      store: row.revenue.store,
      courses: row.revenue.courses,
      gifts: row.revenue.gifts,
      total: sumRevenue(row.revenue),
      newsletter: row.revenue.newsletter,
    }));
    monthly.push({
      id: "total",
      label: `${data.months} months`,
      partial: false,
      isTotal: true,
      plans: data.totals.revenue.plans,
      store: data.totals.revenue.store,
      courses: data.totals.revenue.courses,
      gifts: data.totals.revenue.gifts,
      total: sumRevenue(data.totals.revenue),
      newsletter: data.totals.revenue.newsletter,
    });
    return monthly;
  }, [data.months, data.series, data.totals.revenue, none]);

  const columns = useMemo(
    () => [
      paidCol.accessor((row) => (row.isTotal ? undefined : row.id), {
        id: "month",
        header: "Month",
        sortUndefined: "last",
        cell: ({ row }) => (
          <span
            className={
              row.original.isTotal
                ? "font-[550] text-foreground"
                : "text-foreground"
            }
          >
            {row.original.label}
            {row.original.partial && (
              <span className="text-(--fr-text-muted)"> so far</span>
            )}
          </span>
        ),
      }),
      paidCol.accessor((row) => (row.isTotal ? undefined : row.plans), {
        id: "plans",
        header: "Plans",
        sortUndefined: "last",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {formatPrice(row.original.plans, currency)}
          </span>
        ),
      }),
      paidCol.accessor((row) => (row.isTotal ? undefined : row.store), {
        id: "store",
        header: "Store",
        sortUndefined: "last",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {formatPrice(row.original.store, currency)}
          </span>
        ),
      }),
      paidCol.accessor((row) => (row.isTotal ? undefined : row.courses), {
        id: "courses",
        header: "Courses",
        sortUndefined: "last",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {formatPrice(row.original.courses, currency)}
          </span>
        ),
      }),
      paidCol.accessor((row) => (row.isTotal ? undefined : row.gifts), {
        id: "gifts",
        header: "Gifts",
        sortUndefined: "last",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {formatPrice(row.original.gifts, currency)}
          </span>
        ),
      }),
      paidCol.accessor((row) => (row.isTotal ? undefined : row.total), {
        id: "total",
        header: "Total",
        sortUndefined: "last",
        cell: ({ row }) => (
          <span
            className={`block text-right tabular-nums ${
              row.original.isTotal
                ? "font-[550] text-foreground"
                : "text-foreground"
            }`}
          >
            {formatPrice(row.original.total, currency)}
          </span>
        ),
      }),
      paidCol.accessor((row) => (row.isTotal ? undefined : row.newsletter), {
        id: "newsletter",
        header: "From the newsletter",
        sortUndefined: "last",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {formatPrice(row.original.newsletter, currency)}
          </span>
        ),
      }),
    ],
    [currency],
  );

  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.id}
      dense
      pageSize={25}
      hideFooterWhenSinglePage
      ariaLabel="Paid, less refunds"
      emptyState={`Nothing was paid in ${currency} in these ${data.months} months.`}
    />
  );
}

function Cancellations({ data }: { data: RevenueReport }) {
  const { cancellations } = data;
  const columns = useMemo(
    () => [
      cancelCol.accessor((row) => cancellationReasons[row.reason], {
        id: "reason",
        header: "Reason",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      cancelCol.accessor("count", {
        header: "Cancellations",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      cancelCol.accessor(
        (row) =>
          cancellations.total > 0 ? row.count / cancellations.total : 0,
        {
          id: "share",
          header: "Share",
          cell: (info) => (
            <span className="block text-right tabular-nums">
              {cancellations.total > 0 ? percent(info.getValue(), 0) : "—"}
            </span>
          ),
        },
      ),
    ],
    [cancellations.total],
  );
  return (
    <DataTable
      data={cancellations.reasons}
      columns={columns}
      getRowId={(row) => row.reason}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Why subscribers cancelled"
      emptyState={`Nobody cancelled in these ${data.months} months.`}
    />
  );
}

const moves: Record<MrrMovement, "+" | "−"> = {
  new: "+",
  reactivation: "+",
  expansion: "+",
  contraction: "−",
  churn: "−",
};

function Changes({ data, demo }: { data: RevenueReport; demo: boolean }) {
  const { currency } = data;
  const rows = useMemo<ChangeRow[]>(
    () =>
      data.changes.map((row, index) => ({
        ...row,
        id: `${row.day}-${row.kind}-${index}`,
      })),
    [data.changes],
  );
  const columns = useMemo(
    () => [
      changeCol.accessor("day", {
        header: "Day",
        cell: (info) => (
          <span className="whitespace-nowrap tabular-nums">
            {shortDay(info.getValue())}
          </span>
        ),
      }),
      changeCol.accessor(
        (row) => row.organization?.name ?? "A deleted workspace",
        {
          id: "customer",
          header: "Customer",
          cell: ({ row }) =>
            row.original.organization ? (
              <span className="text-foreground">
                {row.original.organization.name}
              </span>
            ) : (
              <span className="text-(--fr-text-muted)">
                A deleted workspace
              </span>
            ),
        },
      ),
      changeCol.accessor((row) => mrrMovementLabels[row.kind], {
        id: "kind",
        header: "Change",
        cell: (info) => info.getValue(),
      }),
      changeCol.accessor((row) => (row.plan ? planName(data, row.plan) : "—"), {
        id: "plan",
        header: "Plan",
        cell: (info) => info.getValue(),
      }),
      changeCol.accessor(
        (row) => (moves[row.kind] === "+" ? row.amount : -row.amount),
        {
          id: "amount",
          header: "MRR moved",
          cell: ({ row }) => (
            <span className="block text-right text-foreground tabular-nums">
              {moves[row.original.kind]}
              {formatPrice(row.original.amount, currency)}
            </span>
          ),
        },
      ),
      changeCol.accessor("mrr", {
        header: "Their MRR",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {formatPrice(info.getValue(), currency)}
          </span>
        ),
      }),
    ],
    [currency, data],
  );
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.id}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Latest changes"
      searchPlaceholder={
        rows.length > 0 ? "Search customer, plan or change…" : undefined
      }
      searchLabel="Search latest changes"
      globalFilterFn={(row, query) =>
        (row.organization?.name ?? "A deleted workspace")
          .toLowerCase()
          .includes(query) ||
        mrrMovementLabels[row.kind].toLowerCase().includes(query) ||
        (row.plan
          ? planName(data, row.plan).toLowerCase().includes(query)
          : false)
      }
      emptyState={
        demo
          ? "Each customer's changes are hidden in the demo: the totals and charts above count them."
          : `No subscription started, changed or ended in these ${data.months} months.`
      }
    />
  );
}

function Filters({
  data,
  onPlan,
  onCurrency,
}: {
  data: RevenueReport;
  onPlan: (plan: string | undefined) => void;
  onCurrency: (currency: string | undefined) => void;
}) {
  if (data.plans.length < 2 && data.currencies.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {data.plans.length > 1 && (
        <Segmented
          type="single"
          aria-label="Plan"
          value={data.plan ?? all}
          className="w-auto max-w-full overflow-x-auto"
          onValueChange={(value) =>
            value && onPlan(value === all ? undefined : value)
          }
        >
          <SegmentedItem value={all} className="flex-none px-2.5">
            All plans
          </SegmentedItem>
          {data.plans.map((plan) => (
            <SegmentedItem
              key={plan.plan}
              value={plan.plan}
              className="flex-none px-2.5"
            >
              {plan.name}
            </SegmentedItem>
          ))}
        </Segmented>
      )}
      {data.currencies.length > 1 && (
        <Segmented
          type="single"
          aria-label="Currency"
          value={data.currency}
          className="w-auto max-w-full overflow-x-auto"
          onValueChange={(value) => value && onCurrency(value)}
        >
          {data.currencies.map((currency) => (
            <SegmentedItem
              key={currency}
              value={currency}
              className="flex-none px-2.5"
            >
              {currency}
            </SegmentedItem>
          ))}
        </Segmented>
      )}
    </div>
  );
}

export function RevenueView({
  months,
  plan,
  currency,
  onPlan,
  onCurrency,
}: {
  months: RevenueWindow;
  /** One plan's MRR, by id. */
  plan: string | undefined;
  /** The currency, when the site has sold in several. */
  currency: string | undefined;
  onPlan: (plan: string | undefined) => void;
  onCurrency: (currency: string | undefined) => void;
}) {
  const report = useQuery(revenueOptions(months, plan, currency));
  const session = useQuery(sessionOptions);
  if (report.isError)
    return (
      <div className="p-5">
        <QueryError error={report.error} retry={() => report.refetch()} />
      </div>
    );
  const data = report.data;
  if (!data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const demo = isReadOnly(session.data?.user.role);
  return (
    <>
      <div className="grid gap-6 p-5">
        {data.sample && (
          <p className="text-(--fr-text-muted)">
            <SampleDataBadge className="mr-2" />
            {sampleDataCopy.analytics}
          </p>
        )}
        {!data.billing ? (
          <Alert tone="info" title="Billing is off">
            Plans can't be sold until Stripe's keys are set: Admin → Setup lists
            what's missing.{" "}
            {data.everPaid
              ? "What was sold before still counts below."
              : data.now.unpriced === 0 &&
                "MRR starts counting with the first paid subscription."}
          </Alert>
        ) : (
          !data.everPaid &&
          // Subscribers nothing has priced yet aren't "none".
          data.now.unpriced === 0 && (
            <Alert tone="info" title="No paid subscriptions yet">
              MRR starts counting when a subscription's first payment is due. A
              free trial counts nothing until then.
              {data.now.trials.count > 0 &&
                ` ${plural(data.now.trials.count, "trial")} would add ${formatPrice(data.now.trials.mrr, data.currency)} a month.`}
            </Alert>
          )
        )}
        {data.now.unpriced > 0 && (
          <Alert
            tone="warning"
            title="Some subscriptions have no price on record"
          >
            {plural(data.now.unpriced, "live subscription")}{" "}
            {data.now.unpriced === 1 ? "hasn't" : "haven't"} had an event from
            Stripe since prices started being kept, so{" "}
            {data.now.unpriced === 1 ? "it counts" : "they count"} as nothing
            until {data.now.unpriced === 1 ? "its" : "their"} next renewal or
            change. That event says what{" "}
            {data.now.unpriced === 1 ? "it pays" : "they pay"}, and the months
            before it are then counted at that price too.
          </Alert>
        )}
        <Filters data={data} onPlan={onPlan} onCurrency={onCurrency} />
        <Headline data={data} />
        <Trend data={data} />
        <p className="text-(--fr-text-muted) leading-[1.5]">
          MRR is each subscription's plan price a month, times its seats, before
          discounts and tax. A yearly price counts a twelfth a month. Active
          subscriptions count, and past-due ones while Stripe retries the
          payment; trials, paused and unpaid ones don't, and nor do one-off
          purchases, payment plans or gifts. A customer's changes on one day
          (UTC) count once, as their net.{" "}
          {data.recordedSince
            ? `Plan, seat and price changes are on record from ${longDay(data.recordedSince)}: before then a subscription counts at the price it had that day.`
            : "No plan, seat or price change is on record yet: each subscription counts at the price it has now, back to its start."}{" "}
          {data.incompleteBefore &&
            `Months before ${longDay(data.incompleteBefore)} leave out subscriptions that ended before then with no price on record. `}
          Amounts in {data.currency} only: currencies are never converted.
        </p>
      </div>
      <Section
        title="By month"
        hint="New and reactivated customers, upgrades, downgrades and cancellations, newest first."
      >
        <Months data={data} />
      </Section>
      <Section
        title="By plan"
        hint={`MRR now, and each plan's own movements over ${data.months} months: a customer who changes plan counts as churned on the one they left and new on the one they joined. New includes reactivated.`}
      >
        <Plans data={data} />
      </Section>
      <Section
        title="Paid, less refunds"
        hint="Plan invoices, store orders, courses and gifts by the month they were paid, less refunds and lost chargebacks, tax included. From the newsletter is the part of the total credited to a newsletter email."
      >
        <Paid data={data} />
      </Section>
      <Section
        title="Why subscribers cancelled"
        hint="The reason picked in Stripe's portal, for cancellations asked for in the window."
      >
        <Cancellations data={data} />
      </Section>
      <Section
        title="Latest changes"
        hint="The latest movements in the window, newest first."
      >
        <Changes data={data} demo={demo} />
      </Section>
    </>
  );
}
