/*
 * A paywall's results (PRD 94), on its overlay's results page: shows,
 * clicks, subscriptions, the rate (subscriptions per show) and the new
 * monthly revenue its subscriptions brought, by day and split by page,
 * plan, device and where the visit came from. Counted as Admin → Analytics
 * counts the same events, so the two agree.
 */
import {
  type AnalyticsWindow,
  type OverlaySource,
  overlayRate,
  overlaySourceLabels,
  type PaywallResults,
  type PlanId,
  paywallSalePlan,
  planCurrency,
  plans,
} from "@repo/contracts";
import {
  ChartLegend,
  createDataTableColumnHelper,
  DataTable,
  Sparkline,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LockKeyhole } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { Tile } from "../admin/list";
import { ShowsLabel, showsLabel } from "../admin/shows-label";
import { formatMoney } from "../billing/copy";
import { count, percent, shortDay } from "../experiments/queries";
import { paywallResultsOptions } from "./queries";

type Split = PaywallResults["pages"][number];

const deviceLabels: Record<string, string> = {
  desktop: "Computer",
  tablet: "Tablet",
  phone: "Phone",
};
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-border border-t">
      <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">{title}</h2>
        {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** New monthly revenue (or store sales), one figure per currency. */
export function mrrText(mrr: PaywallResults["totals"]["mrr"]) {
  if (!mrr.length) return formatMoney(0, planCurrency);
  return mrr.map((each) => formatMoney(each.amount, each.currency)).join(" + ");
}

function Tiles({ data }: { data: PaywallResults }) {
  const labels = data.daily.map((day) => shortDay(day.day));
  const { totals } = data;
  // Store sales only on a paywall that has sold something (part C).
  const selling = totals.sales.length > 0;
  return (
    <div
      className={`grid gap-2.5 max-xl:grid-cols-3 max-md:grid-cols-2 max-sm:grid-cols-1 ${selling ? "grid-cols-6" : "grid-cols-5"}`}
    >
      <Tile
        label={<ShowsLabel />}
        value={count(totals.shows)}
        hint="Times it showed"
      >
        <Sparkline
          label="Shows each day"
          values={data.daily.map((day) => day.shows)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Clicks"
        value={count(totals.clicks)}
        hint="On a plan or Sign in"
      >
        <Sparkline
          label="Clicks each day"
          values={data.daily.map((day) => day.clicks)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Conversions"
        value={count(totals.conversions)}
        hint="Subscriptions and store sales started from it"
      >
        <Sparkline
          label="Conversions each day"
          values={data.daily.map((day) => day.conversions)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Conversion rate"
        value={totals.shows ? percent(totals.rate) : "—"}
        hint="Conversions per show"
      >
        <Sparkline
          label="Conversion rate each day"
          values={data.daily.map((day) =>
            overlayRate(day.shows, day.conversions),
          )}
          labels={labels}
          format={(value) => percent(value)}
        />
      </Tile>
      <Tile
        label="New monthly revenue"
        value={mrrText(totals.mrr)}
        hint="From its subscriptions, yearly plans by the month"
      />
      {selling && (
        <Tile
          label="Store sales"
          value={mrrText(totals.sales)}
          hint="Its products, paid for once, after discounts"
        />
      )}
    </div>
  );
}

function Daily({ data }: { data: PaywallResults }) {
  const series = (
    [
      ["shows", showsLabel],
      ["clicks", "Clicks"],
      ["conversions", "Conversions"],
    ] as const
  ).map(([id, name], index) => ({
    id,
    name,
    index,
    points: data.daily.map((day) => ({ x: shortDay(day.day), y: day[id] })),
  }));
  return (
    <div className="grid gap-2.5">
      <ChartLegend items={series} />
      <TrendChart
        label={`Shows, clicks and conversions each day, last ${data.days} days`}
        series={series}
        format={count}
        height={200}
      />
    </div>
  );
}

const splitCol = createDataTableColumnHelper<Split>();

function SplitTable({
  rows,
  heading,
  label,
  mono = false,
  shows = true,
  empty,
}: {
  rows: Split[];
  heading: string;
  label: (key: string | null) => string;
  mono?: boolean;
  /**
   * With its shows and rate. Plans has neither: a paywall shows every plan
   * that opens the lock at once, so a show has no plan.
   */
  shows?: boolean;
  empty: string;
}) {
  const columns = useMemo(() => {
    const labelCol = splitCol.accessor((row) => label(row.key), {
      id: "label",
      header: heading,
      cell: ({ row }) => (
        <span
          className={
            mono && row.original.key
              ? "font-mono text-[11px]"
              : "text-foreground"
          }
        >
          {label(row.original.key)}
        </span>
      ),
    });
    const clicksCol = splitCol.accessor("clicks", {
      header: () => <span className="block text-right">Clicks</span>,
      cell: (info) => (
        <span className="block text-right tabular-nums">
          {count(info.getValue())}
        </span>
      ),
    });
    const conversionsCol = splitCol.accessor("conversions", {
      header: () => <span className="block text-right">Conversions</span>,
      cell: (info) => (
        <span className="block text-right tabular-nums">
          {count(info.getValue())}
        </span>
      ),
    });
    if (!shows) return [labelCol, clicksCol, conversionsCol];
    return [
      labelCol,
      splitCol.accessor("shows", {
        header: () => (
          <span className="block text-right">
            <ShowsLabel short />
          </span>
        ),
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      clicksCol,
      conversionsCol,
      splitCol.accessor(
        (row) => (row.shows ? overlayRate(row.shows, row.conversions) : -1),
        {
          id: "rate",
          header: () => <span className="block text-right">Rate</span>,
          cell: ({ row }) => (
            <span className="block text-right tabular-nums">
              {row.original.shows
                ? percent(
                    overlayRate(row.original.shows, row.original.conversions),
                  )
                : "—"}
            </span>
          ),
        },
      ),
    ];
  }, [heading, label, mono, shows]);
  return (
    <div className="px-5 pb-4">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.key ?? "unknown"}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel={heading}
        emptyState={empty}
      />
    </div>
  );
}

function Report({ data }: { data: PaywallResults }) {
  const nothing =
    !data.totals.shows && !data.totals.clicks && !data.totals.conversions;
  const since = shortDay(data.daily[0]?.day ?? "");
  return (
    <>
      <div className="grid gap-2.5 p-5">
        <Tiles data={data} />
        <p className="text-(--fr-text-muted) text-[12px]">
          Since {since} (UTC), counted as{" "}
          <Link
            to="/admin/analytics"
            search={{ days: data.days as AnalyticsWindow }}
            className="underline underline-offset-2 hover:text-foreground"
          >
            Analytics
          </Link>{" "}
          counts them: shows and clicks only from visitors who accepted
          analytics; conversions from Stripe and paid orders, for everyone.
        </p>
      </div>
      {nothing ? (
        <div className="grid justify-items-center gap-2 border-border border-t px-5 py-14 text-center">
          <LockKeyhole className="size-5 text-(--fr-text-muted)" />
          <p className="font-[550] text-foreground">
            No shows in the last {data.days} days
          </p>
          <p className="max-w-[440px] text-muted-foreground leading-[1.6]">
            Once a locked page or section shows it, its shows, clicks and
            conversions appear here, by day, page, plan, device and source.
          </p>
        </div>
      ) : (
        <>
          <Section title="Each day">
            <div className="px-5 pb-5">
              <Daily data={data} />
            </div>
          </Section>
          <Section title="Pages" hint="The 25 where it showed most">
            <SplitTable
              rows={data.pages}
              heading="Page"
              mono
              label={(key) => key ?? "Not recorded"}
              empty="It hasn't shown on a page in this window."
            />
          </Section>
          <Section
            title="Plans"
            hint="The plan clicked, and subscribed to or bought"
          >
            <SplitTable
              rows={data.plans}
              heading="Plan"
              shows={false}
              label={(key) =>
                key === paywallSalePlan
                  ? "A product (store)"
                  : key
                    ? (plans[key as PlanId]?.name ?? capital(key))
                    : "Sign in"
              }
              empty="Nobody chose a plan in this window."
            />
          </Section>
          <div className="grid lg:grid-cols-2">
            <Section title="Devices">
              <SplitTable
                rows={data.devices}
                heading="Device"
                label={(key) =>
                  key ? (deviceLabels[key] ?? capital(key)) : "Not recorded"
                }
                empty="No devices recorded in this window."
              />
            </Section>
            <Section title="Where visitors came from">
              <SplitTable
                rows={data.sources}
                heading="Source"
                label={(key) =>
                  key
                    ? capital(overlaySourceLabels[key as OverlaySource] ?? key)
                    : "Not recorded"
                }
                empty="No sources recorded in this window."
              />
            </Section>
          </div>
        </>
      )}
    </>
  );
}

/** A paywall's report for the window, loaded here. */
export function PaywallReport({
  id,
  days,
}: {
  id: string;
  days: AnalyticsWindow;
}) {
  const results = useQuery(paywallResultsOptions(id, days));
  if (results.isError)
    return (
      <div className="p-5">
        <QueryError error={results.error} retry={() => results.refetch()} />
      </div>
    );
  if (!results.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return (
    <div aria-busy={results.isPlaceholderData || undefined}>
      <Report data={results.data} />
    </div>
  );
}
