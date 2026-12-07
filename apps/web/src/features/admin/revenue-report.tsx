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
} from "@repo/contracts";
import {
  Alert,
  ChartLegend,
  Segmented,
  SegmentedItem,
  ShareBar,
  Sparkline,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { revenueOptions } from "../analytics/queries";
import { sessionOptions } from "../auth/queries";
import { count, percent, plural, shortDay } from "../experiments/queries";
import { EmptyRow, Tile } from "./list";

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
      {children}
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

function Months({ data }: { data: RevenueReport }) {
  const { currency } = data;
  const moved = (amount: number, sign: "+" | "−", className = "") => (
    <TableCell className={`text-right tabular-nums ${className}`}>
      <Moved amount={amount} currency={currency} sign={sign} />
    </TableCell>
  );
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Month</TableHead>
          <TableHead className="text-right max-sm:hidden">New</TableHead>
          <TableHead className="text-right max-lg:hidden">
            Reactivated
          </TableHead>
          <TableHead className="text-right max-md:hidden">Expansion</TableHead>
          <TableHead className="text-right max-md:hidden">
            Contraction
          </TableHead>
          <TableHead className="text-right max-sm:hidden">Churned</TableHead>
          <TableHead className="text-right">Net</TableHead>
          <TableHead className="text-right">MRR</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...data.series].reverse().map((row) => (
          <TableRow key={row.month}>
            <TableCell className="text-foreground">
              {monthName(row.month)}
              {row.partial && (
                <span className="text-(--fr-text-muted)"> so far</span>
              )}
            </TableCell>
            {moved(row.new, "+", "max-sm:hidden")}
            {moved(row.reactivation, "+", "max-lg:hidden")}
            {moved(row.expansion, "+", "max-md:hidden")}
            {moved(row.contraction, "−", "max-md:hidden")}
            {moved(row.churn, "−", "max-sm:hidden")}
            <TableCell className="text-right tabular-nums">
              {signedMoney(row.net, currency)}
            </TableCell>
            <TableCell className="text-right tabular-nums text-foreground">
              {formatPrice(row.mrr, currency)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
  return (
    <>
      {total > 0 && data.plans.length > 1 && (
        <div className="grid gap-2 px-5 pb-3">
          <ShareBar segments={segments} aria-hidden />
          <ChartLegend items={segments.filter((each) => each.value > 0)} />
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Plan</TableHead>
            <TableHead className="text-right max-sm:hidden">
              Subscriptions
            </TableHead>
            <TableHead className="text-right">MRR</TableHead>
            <TableHead className="text-right">Share</TableHead>
            <TableHead className="text-right max-md:hidden">New</TableHead>
            <TableHead className="text-right max-lg:hidden">
              Expansion
            </TableHead>
            <TableHead className="text-right max-lg:hidden">
              Contraction
            </TableHead>
            <TableHead className="text-right max-md:hidden">Churned</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.plans.length === 0 && (
            <EmptyRow columns={8}>
              No plan has had a paying subscription in {data.currency} yet.
            </EmptyRow>
          )}
          {data.plans.map((plan) => (
            <TableRow key={plan.plan}>
              <TableCell className="text-foreground">{plan.name}</TableCell>
              <TableCell className="text-right tabular-nums max-sm:hidden">
                {count(plan.subscriptions)}
              </TableCell>
              <TableCell className="text-right tabular-nums text-foreground">
                {formatPrice(plan.mrr, currency)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {total > 0 ? percent(plan.mrr / total, 0) : "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums max-md:hidden">
                <Moved
                  amount={plan.new + plan.reactivation}
                  currency={currency}
                  sign="+"
                />
              </TableCell>
              <TableCell className="text-right tabular-nums max-lg:hidden">
                <Moved amount={plan.expansion} currency={currency} sign="+" />
              </TableCell>
              <TableCell className="text-right tabular-nums max-lg:hidden">
                <Moved amount={plan.contraction} currency={currency} sign="−" />
              </TableCell>
              <TableCell className="text-right tabular-nums max-md:hidden">
                <Moved amount={plan.churn} currency={currency} sign="−" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

function Paid({ data }: { data: RevenueReport }) {
  const { currency } = data;
  const sum = (row: RevenueReport["totals"]["revenue"]) =>
    row.plans + row.store + row.courses + row.gifts;
  const cells = (row: RevenueReport["totals"]["revenue"], strong = false) => (
    <>
      <TableCell className="text-right tabular-nums max-sm:hidden">
        {formatPrice(row.plans, currency)}
      </TableCell>
      <TableCell className="text-right tabular-nums max-sm:hidden">
        {formatPrice(row.store, currency)}
      </TableCell>
      <TableCell className="text-right tabular-nums max-md:hidden">
        {formatPrice(row.courses, currency)}
      </TableCell>
      <TableCell className="text-right tabular-nums max-md:hidden">
        {formatPrice(row.gifts, currency)}
      </TableCell>
      <TableCell
        className={`text-right tabular-nums ${strong ? "font-[550] text-foreground" : "text-foreground"}`}
      >
        {formatPrice(sum(row), currency)}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {formatPrice(row.newsletter, currency)}
      </TableCell>
    </>
  );
  const none = sum(data.totals.revenue) === 0;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Month</TableHead>
          <TableHead className="text-right max-sm:hidden">Plans</TableHead>
          <TableHead className="text-right max-sm:hidden">Store</TableHead>
          <TableHead className="text-right max-md:hidden">Courses</TableHead>
          <TableHead className="text-right max-md:hidden">Gifts</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead className="text-right">From the newsletter</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {none ? (
          <EmptyRow columns={7}>
            Nothing was paid in {currency} in these {data.months} months.
          </EmptyRow>
        ) : (
          <>
            {[...data.series].reverse().map((row) => (
              <TableRow key={row.month}>
                <TableCell className="text-foreground">
                  {monthName(row.month)}
                  {row.partial && (
                    <span className="text-(--fr-text-muted)"> so far</span>
                  )}
                </TableCell>
                {cells(row.revenue)}
              </TableRow>
            ))}
            <TableRow className="hover:bg-transparent">
              <TableCell className="font-[550] text-foreground">
                {data.months} months
              </TableCell>
              {cells(data.totals.revenue, true)}
            </TableRow>
          </>
        )}
      </TableBody>
    </Table>
  );
}

function Cancellations({ data }: { data: RevenueReport }) {
  const { cancellations } = data;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Reason</TableHead>
          <TableHead className="w-32 text-right">Cancellations</TableHead>
          <TableHead className="w-24 text-right">Share</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {cancellations.total === 0 && (
          <EmptyRow columns={3}>
            Nobody cancelled in these {data.months} months.
          </EmptyRow>
        )}
        {cancellations.reasons.map((row) => (
          <TableRow key={row.reason}>
            <TableCell className="text-foreground">
              {cancellationReasons[row.reason]}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {count(row.count)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {percent(row.count / cancellations.total, 0)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-24">Day</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Change</TableHead>
          <TableHead className="max-sm:hidden">Plan</TableHead>
          <TableHead className="text-right">MRR moved</TableHead>
          <TableHead className="text-right max-md:hidden">Their MRR</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.changes.length === 0 && (
          <EmptyRow columns={6}>
            {demo
              ? "Each customer's changes are hidden in the demo: the totals and charts above count them."
              : `No subscription started, changed or ended in these ${data.months} months.`}
          </EmptyRow>
        )}
        {data.changes.map((row, index) => (
          <TableRow
            // Two movements can share a day, a kind and an amount.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list never reorders in place.
            key={`${row.day}-${row.kind}-${index}`}
          >
            <TableCell className="whitespace-nowrap">
              {shortDay(row.day)}
            </TableCell>
            <TableCell className="max-w-0 truncate max-sm:whitespace-normal">
              {row.organization ? (
                <span className="text-foreground">{row.organization.name}</span>
              ) : (
                <span className="text-(--fr-text-muted)">
                  A deleted workspace
                </span>
              )}
            </TableCell>
            <TableCell>{mrrMovementLabels[row.kind]}</TableCell>
            <TableCell className="max-sm:hidden">
              {row.plan ? planName(data, row.plan) : "—"}
            </TableCell>
            <TableCell className="text-right tabular-nums text-foreground">
              {moves[row.kind]}
              {formatPrice(row.amount, currency)}
            </TableCell>
            <TableCell className="text-right tabular-nums max-md:hidden">
              {formatPrice(row.mrr, currency)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
