import {
  type Experiment,
  type ExperimentResults,
  type ExperimentVariant,
  experimentLimits,
  isSampleData,
  sampleDataCopy,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChanceMeter,
  ChartLegend,
  Metric,
  Segmented,
  SegmentedItem,
  SeriesSwatch,
  ShareBar,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TrendChart,
  type TrendSeries,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Columns2, Download, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { VariantSpeed } from "../admin/speed-report";
import { formatMoney } from "../billing/copy";
import { VariantLinks } from "../links/variant-links";
import { ChangeSummary } from "./changes";
import { dayRange, downloadText, resultsCsv, resultsCsvName } from "./export";
import { PinnedNote } from "./link-results";
import {
  count,
  durationCopy,
  noWinnerCopy,
  percent,
  resultsOptions,
  shortDay,
  signedPercent,
} from "./queries";
import { AudienceLeaders, SegmentResults } from "./segments";

type ChartMode = "rate" | "visitors" | "conversions";

/** Daily rows to one line per variant, with empty days filled in. */
function chartSeries(
  results: ExperimentResults,
  mode: ChartMode,
): TrendSeries[] {
  const dates = dayRange(results.daily);
  return results.variants.map((variant, index) => {
    const rows = new Map(
      results.daily
        .filter((row) => row.variantId === variant.variantId)
        .map((row) => [row.date, row]),
    );
    let visitors = 0;
    let conversions = 0;
    return {
      id: variant.variantId,
      name: variant.name,
      index,
      points: dates.map((date) => {
        const row = rows.get(date);
        visitors += row?.visitors ?? 0;
        conversions += row?.conversions ?? 0;
        const y =
          mode === "rate"
            ? visitors
              ? conversions / visitors
              : null
            : mode === "visitors"
              ? (row?.visitors ?? 0)
              : (row?.conversions ?? 0);
        return { x: shortDay(date), y };
      }),
    };
  });
}

export function ResultsPanel({ experiment }: { experiment: Experiment }) {
  const results = useQuery(resultsOptions(experiment.id, experiment.status));
  const [mode, setMode] = useState<ChartMode>("rate");
  const series = useMemo(
    () => (results.data ? chartSeries(results.data, mode) : []),
    [results.data, mode],
  );
  if (results.isPending) return <Loading />;
  if (results.isError)
    return <QueryError error={results.error} retry={() => results.refetch()} />;
  const data = results.data;
  const visitors = data.variants.reduce((sum, v) => sum + v.visitors, 0);
  const conversions = data.variants.reduce((sum, v) => sum + v.conversions, 0);
  const leader = [...data.variants].sort((a, b) => b.best - a.best)[0];
  // Before anyone visits, the chances are only the prior; don't show them.
  const measured = data.variants.some((variant) => variant.visitors > 0);
  const suggested = data.variants.find(
    (variant) => variant.variantId === data.suggestedWinnerId,
  );
  const duration = durationCopy(experiment.startedAt, experiment.endedAt);
  const short = data.variants.filter(
    (variant) => variant.visitors < experimentLimits.minVisitors,
  ).length;
  // Each page variant's edits, shown under its name.
  const byId = new Map(experiment.variants.map((v) => [v.id, v]));
  // Revenue bandits (PRD 53): money in the currency most payers used.
  const revenueTest = experiment.reward === "revenue";
  const currency = data.currency ?? null;
  const money = (minor: number, precise = false) =>
    currency ? formatMoney(minor, currency, precise) : "—";
  const revenue = data.variants.reduce((sum, v) => sum + (v.revenue ?? 0), 0);
  // Refunds and lost chargebacks already taken out of revenue (PRD 62).
  const refunds = data.refunds;
  return (
    <div className="grid gap-5">
      {isSampleData(experiment.id) && (
        <p className="rounded-(--fr-radius) border border-(--fr-card-border) px-3 py-2 text-muted-foreground leading-[1.6]">
          {sampleDataCopy.experiment}
        </p>
      )}
      <div
        className={`grid gap-2.5 max-lg:grid-cols-2 ${revenueTest ? "grid-cols-5" : "grid-cols-4"}`}
      >
        <Metric label="Visitors" value={count(visitors)} />
        <Metric label="Conversions" value={count(conversions)} />
        <Metric
          label="Conversion rate"
          value={visitors ? percent(conversions / visitors) : "—"}
        />
        {revenueTest && (
          <Metric
            label="Revenue per visitor"
            value={visitors && currency ? money(revenue / visitors) : "—"}
          />
        )}
        <Metric
          label={
            experiment.status === "draft"
              ? "Not started"
              : experiment.status === "completed"
                ? "Ran for"
                : "Running for"
          }
          value={experiment.status === "draft" ? "—" : duration}
        />
      </div>

      <div
        role="status"
        data-tour="experiment-verdict"
        className="flex items-start gap-2.5 rounded-(--fr-radius) bg-(--fr-input) p-3 leading-[1.6]"
      >
        <Trophy className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted)" />
        {suggested ? (
          <span>
            <strong className="font-[550]">{suggested.name}</strong> is{" "}
            {percent(suggested.best, 0)} likely to be the best variant
            {revenueTest && " for revenue per visitor"}
            {suggested.uplift !== null &&
              `, ${signedPercent(suggested.uplift)} against the control`}
            {isSampleData(experiment.id)
              ? ". In your own copy, you would promote it from here."
              : experiment.status === "completed"
                ? ". Use Promote to make it the page."
                : ". You can complete the test and promote it."}
          </span>
        ) : experiment.status === "draft" ? (
          <span>Results appear here once the test is running.</span>
        ) : (
          <span>{noWinnerCopy(experiment.status, short, leader)}</span>
        )}
      </div>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="mr-auto font-[550] text-foreground">Over time</h2>
          <Button
            variant="secondary"
            disabled={data.daily.length === 0}
            onClick={() =>
              downloadText(
                resultsCsv(data),
                resultsCsvName(experiment.name),
                "text/csv;charset=utf-8",
              )
            }
          >
            <Download />
            Download CSV
          </Button>
          <Segmented
            type="single"
            aria-label="Chart"
            value={mode}
            onValueChange={(value) => value && setMode(value as ChartMode)}
            className="w-auto whitespace-nowrap"
          >
            <SegmentedItem value="rate" className="px-2.5">
              Conversion rate
            </SegmentedItem>
            <SegmentedItem value="visitors" className="px-2.5">
              Visitors
            </SegmentedItem>
            <SegmentedItem value="conversions" className="px-2.5">
              Conversions
            </SegmentedItem>
          </Segmented>
        </div>
        <ChartLegend
          items={data.variants.map((variant, index) => ({
            id: variant.variantId,
            name: variant.name,
            index,
          }))}
        />
        {data.daily.length === 0 ? (
          <div className="grid h-[220px] place-content-center rounded-(--fr-radius) border border-border border-dashed text-(--fr-text-muted)">
            No visitors yet.
          </div>
        ) : (
          <TrendChart
            label={
              mode === "rate"
                ? "Cumulative conversion rate by day, per variant"
                : mode === "visitors"
                  ? "New visitors by day, per variant"
                  : "Conversions by day, per variant"
            }
            series={series}
            format={
              mode === "rate"
                ? (value) => percent(value, value < 0.1 ? 1 : 0)
                : (value) => count(Math.round(value))
            }
          />
        )}
        {mode === "rate" && data.daily.length > 0 && (
          <p className="text-(--fr-text-muted)">
            Each point is the rate from the start of the test to that day.
          </p>
        )}
      </section>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="mr-auto font-[550] text-foreground">Variants</h2>
          <Button asChild variant="secondary">
            <Link
              to="/admin/experiments/$experimentId/compare"
              params={{ experimentId: experiment.id }}
            >
              <Columns2 />
              Compare
            </Link>
          </Button>
        </div>
        {measured && <PinnedNote experiment={experiment} />}
        <div className="overflow-x-auto rounded-(--fr-radius) border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Variant</TableHead>
                <TableHead className="text-right max-xl:hidden">
                  Traffic
                </TableHead>
                <TableHead className="text-right">Visitors</TableHead>
                <TableHead className="text-right">Conversions</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                {revenueTest && (
                  <>
                    <TableHead className="text-right">Revenue</TableHead>
                    <TableHead className="text-right">Per visitor</TableHead>
                  </>
                )}
                <TableHead className="text-right">Uplift</TableHead>
                <TableHead className="min-w-28">Beats control</TableHead>
                <TableHead className="min-w-28">Best</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.variants.map((variant, index) => (
                <TableRow key={variant.variantId}>
                  <TableCell className="max-w-52">
                    <span className="flex items-center gap-2">
                      <SeriesSwatch index={index} />
                      {variant.name}
                      {index === 0 && variant.name !== "Control" && (
                        <Badge variant="label">Control</Badge>
                      )}
                      {variant.variantId === data.suggestedWinnerId && (
                        <Badge variant="tint">Winner</Badge>
                      )}
                      {variant.variantId === experiment.winnerVariantId && (
                        <Badge variant="component">Chosen</Badge>
                      )}
                    </span>
                    {byId.get(variant.variantId) && (
                      <ChangeSummary
                        variant={
                          byId.get(variant.variantId) as ExperimentVariant
                        }
                        className="mt-0.5 pl-4"
                      />
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-xl:hidden">
                    {percent(variant.share, 0)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(variant.visitors)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(variant.conversions)}
                  </TableCell>
                  <TableCell
                    className="text-right tabular-nums"
                    title={`95% interval ${percent(variant.low)} to ${percent(variant.high)}`}
                  >
                    {variant.visitors ? percent(variant.rate) : "—"}
                    {variant.visitors > 0 && (
                      <span className="block text-(--fr-text-muted) text-[10px]">
                        {percent(variant.low)}–{percent(variant.high)}
                      </span>
                    )}
                  </TableCell>
                  {revenueTest && (
                    <>
                      <TableCell className="text-right tabular-nums">
                        {money(variant.revenue ?? 0)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {variant.visitors
                          ? money(variant.revenuePerVisitor ?? 0, true)
                          : "—"}
                      </TableCell>
                    </>
                  )}
                  <TableCell className="text-right tabular-nums">
                    {variant.uplift === null
                      ? "—"
                      : signedPercent(variant.uplift)}
                  </TableCell>
                  <TableCell>
                    {variant.beatControl === null || !measured ? (
                      <span className="text-(--fr-text-muted)">—</span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <ChanceMeter
                          label={`${variant.name} beats the control`}
                          value={variant.beatControl}
                          index={index}
                        />
                        <span className="w-9 text-right tabular-nums">
                          {percent(variant.beatControl, 0)}
                        </span>
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {measured ? (
                      <span className="flex items-center gap-2">
                        <ChanceMeter
                          label={`${variant.name} is the best variant`}
                          value={variant.best}
                          threshold={experimentLimits.winnerChance}
                          index={index}
                        />
                        <span className="w-9 text-right tabular-nums">
                          {percent(variant.best, 0)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-(--fr-text-muted)">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="grid gap-1.5">
          <span className="text-(--fr-text-muted)">
            {experiment.allocation !== "bandit"
              ? "Share of new visitors"
              : experiment.context
                ? `Share of new visitors now, across everyone (each ${experiment.context} gets its own once it has enough visitors)`
                : "Share of new visitors now (the bandit moves it toward the variants that are winning)"}
          </span>
          <ShareBar
            aria-label="Share of new visitors by variant"
            segments={data.variants.map((variant, index) => ({
              id: variant.variantId,
              name: variant.name,
              value: variant.share,
              index,
            }))}
          />
        </div>
        {revenueTest && (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Revenue is each new customer's first payment after tax
            {currency ? `, in ${currency.toUpperCase()}` : ""}. Payments in
            another currency count as conversions but not as revenue. Uplift and
            the chances compare revenue per visitor.
          </p>
        )}
        {revenueTest && currency && refunds && refunds.amount > 0 && (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Refunds and chargebacks took {money(refunds.amount)} (after tax)
            back out of {refunds.payments}{" "}
            {refunds.payments === 1 ? "payment" : "payments"}. The revenue shown
            is what's left.
          </p>
        )}
      </section>

      {/* One pinned link and QR code per variant (PRD 149 part B), while
          the test runs; a product page's test says why it has none. */}
      {(experiment.status === "running" || experiment.status === "paused") &&
        !isSampleData(experiment.id) && (
          <VariantLinks experiment={experiment} />
        )}
      {measured && !isSampleData(experiment.id) && (
        <VariantSpeed experimentId={experiment.id} />
      )}
      {measured && experiment.context && (
        <AudienceLeaders experiment={experiment} />
      )}
      {measured && <SegmentResults experiment={experiment} />}
    </div>
  );
}
