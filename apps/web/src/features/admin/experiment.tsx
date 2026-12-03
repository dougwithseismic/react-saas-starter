import {
  controlKey,
  type Experiment,
  type ExperimentAction,
  type ExperimentResults,
  type ExperimentVariant,
  type ExperimentVariantInput,
  evenWeights,
  experimentLimits,
  experimentSchema,
  isSampleData,
  type Page,
  sampleDataCopy,
  toEventGoal,
  variantKeys,
  variantSide,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChanceMeter,
  ChartLegend,
  Checklist,
  type ChecklistItem,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
  Input,
  Metric,
  PanelSection,
  Segmented,
  SegmentedItem,
  SeriesSwatch,
  ShareBar,
  SidePanel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  TrendChart,
  type TrendSeries,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarClock,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  GitCompareArrows,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { post } from "../../lib/api";
import { formatMoney } from "../billing/copy";
import {
  CompleteDialog,
  DeleteExperimentDialog,
  StartAnywayDialog,
  StartOverDialog,
  staleVariants,
  startNeedsCheck,
  unchangedVariants,
  useExperimentMutations,
  useRebase,
} from "../experiments/actions";
import { BanditSettings } from "../experiments/bandit-settings";
import {
  ChangeSummary,
  changeCountCopy,
  VariantChanges,
} from "../experiments/changes";
import {
  dayRange,
  downloadText,
  resultsCsv,
  resultsCsvName,
} from "../experiments/export";
import {
  GoalBuilder,
  goalProblem,
  useGoalNames,
} from "../experiments/goal-builder";
import { PromoteDialog, type Promoted } from "../experiments/promote";
import {
  count,
  durationCopy,
  experimentOptions,
  experimentPath,
  experimentsKey,
  goalCopy,
  percent,
  resultsOptions,
  saveVariants,
  scheduleCopy,
  scheduleTime,
  shortDay,
  signedPercent,
  variantInputs,
} from "../experiments/queries";
import { ScheduleFields } from "../experiments/schedule";
import { AudienceLeaders, SegmentResults } from "../experiments/segments";
import { useTestPath } from "../experiments/test-path";
import { ExperimentStatusBadge } from "./experiments";
import { pageOptions } from "./queries";
import { VariantSpeed } from "./speed-report";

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

function ResultsPanel({ experiment }: { experiment: Experiment }) {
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
        ) : short > 0 ? (
          <span>
            Waiting for data: {short} variant{short === 1 ? " has" : "s have"}{" "}
            fewer than {experimentLimits.minVisitors} visitors. A winner is
            suggested once every variant has {experimentLimits.minVisitors} and
            one is {percent(experimentLimits.winnerChance, 0)} likely to be
            best.
          </span>
        ) : (
          <span>
            No clear winner yet.{" "}
            {leader &&
              `${leader.name} leads with a ${percent(leader.best, 0)} chance to be best; a winner is suggested at ${percent(experimentLimits.winnerChance, 0)}.`}
            {experiment.status === "completed" &&
              " You can still promote any variant with Promote."}
          </span>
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

/** A variant on its page; `path` is where the page shows (useTestPath). */
const previewHref = (path: string, experiment: Experiment, key: string) =>
  `${path}?experiment=${encodeURIComponent(experiment.id)}&variant=${key}`;

const listFormat = new Intl.ListFormat("en-GB", { type: "conjunction" });
const nameList = (list: { name: string }[]) =>
  listFormat.format(list.map((variant) => variant.name));

const relabel = (list: ExperimentVariantInput[]) => {
  const weights = evenWeights(list.length);
  return list.map((variant, i) => ({
    ...variant,
    key: variantKeys[i] ?? "h",
    weight: weights[i] ?? 0,
  }));
};

function draftProblem(
  list: ExperimentVariantInput[],
  allocation: Experiment["allocation"],
) {
  if (list.some((variant) => !variant.name.trim()))
    return "Give every variant a name.";
  const total = list.reduce((sum, variant) => sum + variant.weight, 0);
  if (allocation === "split" && total !== 100)
    return `Traffic adds up to ${total}%. Make it 100%.`;
  return null;
}

/**
 * A draft's variant names and weights, edited in place. Each valid change
 * saves after a short pause (or at once on blur, add and remove), and the
 * server's copy replaces the local one only while nothing is waiting to save.
 */
function useVariantDraft(experiment: Experiment) {
  const queryClient = useQueryClient();
  const serverJson = JSON.stringify(variantInputs(experiment.variants));
  const [draft, setDraft] = useState<ExperimentVariantInput[]>(() =>
    JSON.parse(serverJson),
  );
  const latest = useRef(draft);
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const server = useRef(serverJson);
  server.current = serverJson;
  useEffect(() => {
    if (!pending.current) {
      const next = JSON.parse(serverJson);
      latest.current = next;
      setDraft(next);
    }
  }, [serverJson]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = useMutation({
    mutationFn: (list: ExperimentVariantInput[]) =>
      saveVariants(experiment, list),
    onSuccess: (saved, list) => {
      if (JSON.stringify(list) === JSON.stringify(latest.current))
        pending.current = false;
      queryClient.setQueryData(
        experimentOptions(experiment.id).queryKey,
        saved,
      );
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
    },
  });
  const { mutate } = save;
  const allocation = experiment.allocation;
  const commit = useCallback(() => {
    clearTimeout(timer.current);
    const list = latest.current;
    if (!pending.current || draftProblem(list, allocation)) return;
    if (JSON.stringify(list) === server.current) {
      pending.current = false;
      return;
    }
    mutate(list);
  }, [allocation, mutate]);
  const change = (list: ExperimentVariantInput[], now = false) => {
    pending.current = true;
    latest.current = list;
    setDraft(list);
    clearTimeout(timer.current);
    timer.current = setTimeout(commit, now ? 0 : 700);
  };
  return {
    draft,
    change,
    commit,
    problem: draftProblem(draft, allocation),
    error: save.error?.message,
  };
}

/**
 * A draft has no results yet, so the main column shows how to get it ready:
 * build each variant, publish the page, start. Variants are named, weighted,
 * added and removed here.
 */
function DraftPanel({
  experiment,
  page,
}: {
  experiment: Experiment;
  page: Page | undefined;
}) {
  const isPage = experiment.kind === "page";
  const shown = useTestPath([experiment.pageSlug]);
  const unchanged = unchangedVariants(experiment);
  const stale = staleVariants(experiment);
  const splitFound = !!page && hasSplitTest(page.content, experiment.id);
  const published = page?.status === "published";
  // A block test's arms are read from the published page, so the draft
  // holding the block has to be published too.
  const publishDone = published && (isPage || !page?.hasUnpublishedChanges);
  const { draft, change, commit, problem, error } = useVariantDraft(experiment);
  const rebase = useRebase(experiment.id);
  const [rebased, setRebased] = useState<{
    variantId: string;
    conflicts: number;
    keepChanges: boolean;
  } | null>(null);
  const [startingOver, setStartingOver] = useState<string | null>(null);
  const runRebase = (variantId: string, keepChanges: boolean) =>
    rebase.mutate(
      { variantId, keepChanges },
      {
        onSuccess: ({ conflicts }) =>
          setRebased({ variantId, conflicts, keepChanges }),
      },
    );
  const saved = new Map(experiment.variants.map((v) => [v.id, v]));
  const total = draft.reduce((sum, variant) => sum + variant.weight, 0);
  const even = evenWeights(draft.length);
  const isEven = draft.every((variant, i) => variant.weight === even[i]);
  const update = (index: number, patch: Partial<ExperimentVariantInput>) =>
    change(
      draft.map((variant, i) =>
        i === index ? { ...variant, ...patch } : variant,
      ),
    );
  const openPage = (
    <Button asChild variant="secondary">
      <Link
        to="/admin/pages/$pageId/edit"
        params={{ pageId: experiment.pageId }}
      >
        Open the page
      </Link>
    </Button>
  );
  const variantsDescription =
    unchanged.length > 0
      ? `${nameList(unchanged)} ${unchanged.length === 1 ? "is" : "are"} still a copy of the page. Use Edit page below.`
      : stale.length > 0
        ? `The page has changed since ${nameList(stale)} ${stale.length === 1 ? "was" : "were"} copied. Update ${stale.length === 1 ? "it" : "them"} below.`
        : "Use Edit page below.";
  const items: ChecklistItem[] = [
    isPage
      ? {
          id: "variants",
          title: "Make the change in each variant",
          description: variantsDescription,
          done: unchanged.length === 0 && stale.length === 0,
        }
      : {
          id: "variants",
          title: "Build the arms in a Split test block",
          description:
            "In the page editor, insert a Split test block (Insert → Testing), choose this experiment in its settings, and build one arm per variant.",
          done: splitFound,
          action: !splitFound && openPage,
        },
    {
      id: "publish",
      title: "Publish the page",
      description: isPage
        ? "The control is the published page, and previews need it too."
        : "Publish the page with the Split test block on it.",
      done: publishDone,
      action: !publishDone && (isPage || splitFound) && openPage,
    },
    {
      id: "start",
      title: experiment.startsAt ? "It starts on schedule" : "Start the test",
      description: experiment.startsAt
        ? `It starts by itself ${scheduleTime(experiment.startsAt)}, once the steps above are done, or use Start test now. Variants, goal and traffic lock once it starts.`
        : "Use Start test at the top. Variants, goal and traffic lock once it starts.",
      done: false,
    },
  ];
  const startingOverVariant = startingOver
    ? saved.get(startingOver)
    : undefined;
  return (
    <div className="grid gap-5">
      <Checklist
        title="Get the test ready"
        description={
          isPage
            ? "Each variant is its own copy of the page. Change what you're testing in it, and keep everything else the same."
            : "This test changes one section. Its arms are built on the page itself."
        }
        items={items}
      />
      <section aria-labelledby="draft-variants" className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            id="draft-variants"
            className="mr-auto font-[550] text-foreground"
          >
            Variants
          </h2>
          {published ? (
            <Button asChild variant="secondary">
              <Link
                to="/admin/experiments/$experimentId/compare"
                params={{ experimentId: experiment.id }}
              >
                <Columns2 />
                Compare
              </Link>
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled
              title="Publish the page to compare variants"
            >
              <Columns2 />
              Compare
            </Button>
          )}
          {draft.length < experimentLimits.variants && (
            <Button
              variant="secondary"
              onClick={() =>
                change(
                  relabel([
                    ...draft,
                    {
                      key: "h",
                      name: `Variant ${variantKeys[draft.length]?.toUpperCase()}`,
                      weight: 0,
                    },
                  ]),
                  true,
                )
              }
            >
              <Plus />
              Add variant
            </Button>
          )}
        </div>
        <ul className="divide-y divide-border rounded-(--fr-radius) border border-border">
          {draft.map((input, index) => {
            const variant = input.id ? saved.get(input.id) : undefined;
            const control = index === 0;
            const notice =
              rebased && variant && rebased.variantId === variant.id
                ? rebased
                : null;
            return (
              <li
                key={input.id ?? `new-${input.key}`}
                className="grid gap-2 px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <SeriesSwatch index={index} />
                  <Input
                    aria-label={`Name of variant ${input.key.toUpperCase()}`}
                    value={input.name}
                    maxLength={60}
                    onChange={(event) =>
                      update(index, { name: event.target.value })
                    }
                    onBlur={commit}
                    onKeyDown={(event) =>
                      event.key === "Enter" && event.currentTarget.blur()
                    }
                    className="w-44 min-w-0 bg-transparent font-[550] text-foreground hover:bg-(--fr-input) focus:bg-(--fr-input) max-sm:min-w-40 max-sm:flex-1"
                  />
                  {control && input.name !== "Control" && (
                    <Badge variant="label">Control</Badge>
                  )}
                  {variant?.changed === false && (
                    <Badge variant="warning">Not changed yet</Badge>
                  )}
                  {variant?.changed === true && (
                    <Badge variant="tint">
                      {variant.changeCount
                        ? changeCountCopy(variant)
                        : "Changed"}
                    </Badge>
                  )}
                  {variant?.stale && (
                    <Badge variant="warning">Page changed</Badge>
                  )}
                  {/* The controls wrap as one group, kept to the right. */}
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    {experiment.allocation === "split" && (
                      <div className="relative w-16 shrink-0">
                        <Input
                          aria-label={`Traffic for ${input.name || `variant ${input.key.toUpperCase()}`}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={100}
                          value={input.weight}
                          onChange={(event) =>
                            update(index, {
                              weight: Math.max(
                                0,
                                Math.min(
                                  100,
                                  Math.round(Number(event.target.value) || 0),
                                ),
                              ),
                            })
                          }
                          onBlur={commit}
                          className="pr-5 text-right tabular-nums"
                        />
                        <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-(--fr-text-muted)">
                          %
                        </span>
                      </div>
                    )}
                    {isPage && !control && (
                      <Button
                        asChild={!!variant}
                        variant={
                          variant?.changed === false ? "primary" : "secondary"
                        }
                        disabled={!variant}
                        title={variant ? undefined : "Saving the new variant…"}
                      >
                        {variant ? (
                          <Link
                            to="/admin/experiments/$experimentId/variants/$variantId/edit"
                            params={{
                              experimentId: experiment.id,
                              variantId: variant.id,
                            }}
                            aria-label={`Edit ${variant.name}'s page`}
                          >
                            <Pencil />
                            Edit page
                          </Link>
                        ) : (
                          <>
                            <Pencil />
                            Edit page
                          </>
                        )}
                      </Button>
                    )}
                    {!isPage && control && (
                      <Button asChild variant="secondary">
                        <Link
                          to="/admin/pages/$pageId/edit"
                          params={{ pageId: experiment.pageId }}
                        >
                          <Pencil />
                          Open the page editor
                        </Link>
                      </Button>
                    )}
                    {published && variant ? (
                      <Button
                        asChild
                        variant="ghost"
                        size="icon"
                        title="Preview on the site"
                      >
                        <a
                          href={previewHref(
                            shown.path(experiment.pageSlug),
                            experiment,
                            variant.key,
                          )}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Preview ${variant.name}`}
                        >
                          <ExternalLink />
                        </a>
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled
                        aria-label={`Preview ${input.name}`}
                        title={
                          published
                            ? "Saving the new variant…"
                            : "Publish the page to preview it"
                        }
                      >
                        <ExternalLink />
                      </Button>
                    )}
                    {!control && draft.length > 2 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${input.name || `variant ${input.key.toUpperCase()}`}`}
                        title="Remove variant"
                        onClick={() =>
                          change(
                            relabel(draft.filter((_, i) => i !== index)),
                            true,
                          )
                        }
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid gap-2 pl-5">
                  {control || !isPage ? (
                    <span className="text-(--fr-text-muted)">
                      {control && isPage
                        ? "The page as visitors see it now."
                        : `Arm ${input.key.toUpperCase()} of the Split test block.`}
                    </span>
                  ) : variant?.changed === false && !variant.stale ? (
                    <span className="text-(--fr-text-muted)">
                      A copy of the page. Open it and make your change.
                    </span>
                  ) : variant ? (
                    <VariantChanges variant={variant} />
                  ) : (
                    <span className="text-(--fr-text-muted)">
                      A new copy of the page.
                    </span>
                  )}
                  {variant?.stale && (
                    <div className="grid gap-2 rounded-(--fr-radius) bg-(--fr-warning-dimmed,var(--fr-input)) p-2.5 leading-[1.6]">
                      <span>
                        The page has changed since {variant.name} was copied
                        from it, so it still shows the old page around{" "}
                        {variant.changed ? "its edits" : "it"}.{" "}
                        {variant.changed
                          ? "Update it to bring in the page's changes and keep its edits."
                          : "Update it to the page as it is now."}
                      </span>
                      <span className="flex flex-wrap gap-2">
                        <Button
                          disabled={rebase.isPending}
                          onClick={() => runRebase(variant.id, true)}
                        >
                          <RefreshCw />
                          Update to the current page
                        </Button>
                        {variant.changed && (
                          <Button
                            variant="ghost"
                            disabled={rebase.isPending}
                            onClick={() => setStartingOver(variant.id)}
                          >
                            Start over from the page…
                          </Button>
                        )}
                      </span>
                    </div>
                  )}
                  {notice && (
                    <Feedback
                      notice={
                        !notice.keepChanges
                          ? `${variant?.name} is a fresh copy of the page.`
                          : notice.conflicts > 0
                            ? `${variant?.name} now has the page's changes. ${notice.conflicts} of its edits clashed with them, and its own version was kept for ${notice.conflicts === 1 ? "that one" : "those"}. Check it in the editor.`
                            : `${variant?.name} now has the page's changes, with its edits on top.`
                      }
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {(experiment.allocation === "split" || problem || error) && (
          <div className="flex flex-wrap items-center gap-2.5">
            {experiment.allocation === "split" && (
              <span
                className={
                  total === 100 ? "text-(--fr-text-muted)" : "text-destructive"
                }
              >
                Traffic{" "}
                {draft.map((variant) => `${variant.weight}%`).join(" / ")}
              </span>
            )}
            {experiment.allocation === "split" && !isEven && (
              <Button
                variant="ghost"
                onClick={() =>
                  change(
                    draft.map((variant, i) => ({
                      ...variant,
                      weight: even[i] ?? 0,
                    })),
                    true,
                  )
                }
              >
                Even split
              </Button>
            )}
          </div>
        )}
        <Feedback error={problem ?? error ?? rebase.error?.message} />
      </section>
      <StartOverDialog
        name={startingOverVariant?.name ?? ""}
        open={!!startingOverVariant}
        onOpenChange={(open) => !open && setStartingOver(null)}
        onConfirm={() => {
          if (startingOver) runRebase(startingOver, false);
          setStartingOver(null);
        }}
      />
    </div>
  );
}

/** A started test's variants, locked, with a preview of each. */
function VariantsSection({ experiment }: { experiment: Experiment }) {
  const shown = useTestPath([experiment.pageSlug]);
  return (
    <PanelSection title="Variants">
      <div className="grid gap-1.5 px-2.5">
        {experiment.variants.map((variant, index) => (
          <div key={variant.id} className="flex min-h-7 items-center gap-1.5">
            <SeriesSwatch index={index} />
            <span className="min-w-0 flex-1 truncate">{variant.name}</span>
            {experiment.allocation === "split" && (
              <span className="text-muted-foreground tabular-nums">
                {variant.weight}%
              </span>
            )}
            <Button
              asChild
              variant="ghost"
              size="icon"
              aria-label={`Preview ${variant.name}`}
              title="Preview on the site"
            >
              <a
                href={previewHref(
                  shown.path(experiment.pageSlug),
                  experiment,
                  variant.key,
                )}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink />
              </a>
            </Button>
          </div>
        ))}
        <p className="text-(--fr-text-muted) leading-[1.6]">
          Variants are locked once a test starts, so every visitor in the
          results saw the same versions.
        </p>
      </div>
    </PanelSection>
  );
}

function SetupPanel({ experiment }: { experiment: Experiment }) {
  const queryClient = useQueryClient();
  const started = experiment.status !== "draft";
  const formNames = useGoalNames(toEventGoal(experiment.goal), started);
  const [name, setName] = useState(experiment.name);
  const [hypothesis, setHypothesis] = useState(experiment.hypothesis);
  useEffect(() => {
    setName(experiment.name);
    setHypothesis(experiment.hypothesis);
  }, [experiment.name, experiment.hypothesis]);
  // The goal is edited as registered events; an older test's goal is shown
  // as the same events. Each valid change saves after a short pause.
  // Only the user's edits save (opening an older draft never writes), and
  // the server's copy replaces the local one only while nothing is edited.
  const saved = JSON.stringify(experiment.goal);
  const [goal, setLocalGoal] = useState(() => toEventGoal(experiment.goal));
  const edited = useRef(false);
  const setGoal = (next: typeof goal) => {
    edited.current = true;
    setLocalGoal(next);
  };
  useEffect(() => {
    if (!edited.current) setLocalGoal(toEventGoal(JSON.parse(saved)));
  }, [saved]);
  const update = useMutation({
    mutationFn: (change: Record<string, unknown>) =>
      post(experimentPath(experiment.id), experimentSchema, change, "PATCH"),
    onSuccess: (saved) => {
      queryClient.setQueryData(
        experimentOptions(experiment.id).queryKey,
        saved,
      );
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
    },
  });
  const { mutate } = update;
  useEffect(() => {
    if (
      !edited.current ||
      started ||
      goalProblem(goal) ||
      JSON.stringify(goal) === saved
    )
      return;
    const timer = setTimeout(() => mutate({ goal }), 600);
    return () => clearTimeout(timer);
  }, [goal, saved, started, mutate]);
  return (
    <SidePanel
      side="right"
      aria-label="Setup"
      className="w-[300px] max-[1099px]:w-full max-[1099px]:border-l-0"
    >
      <div className="flex h-12.75 shrink-0 items-center pl-2.5">
        <h2 className="font-[550] text-foreground">Setup</h2>
      </div>
      <PanelSection title="Test">
        <div className="grid gap-2.5 px-2.5">
          <Input
            aria-label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={() =>
              name.trim() && name !== experiment.name && update.mutate({ name })
            }
          />
          <Textarea
            aria-label="Hypothesis"
            placeholder="We think a shorter headline will get more sign-ups because…"
            value={hypothesis}
            onChange={(event) => setHypothesis(event.target.value)}
            onBlur={() =>
              hypothesis !== experiment.hypothesis &&
              update.mutate({ hypothesis })
            }
          />
          <span className="text-(--fr-text-muted)">
            {experiment.kind === "page" ? "Whole page" : "One section"} on{" "}
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: experiment.pageId }}
              className="text-tint"
            >
              {experiment.pageTitle}
            </Link>
          </span>
        </div>
      </PanelSection>
      <PanelSection title="Goal">
        <div className="px-2.5">
          {started ? (
            <span>{goalCopy(experiment.goal, formNames)}</span>
          ) : (
            <GoalBuilder goal={goal} onChange={setGoal} />
          )}
        </div>
      </PanelSection>
      <PanelSection title="Traffic">
        <div className="grid gap-2.5 px-2.5">
          <Segmented
            type="single"
            aria-label="Traffic"
            value={experiment.allocation}
            disabled={started}
            onValueChange={(value) =>
              value &&
              value !== experiment.allocation &&
              update.mutate({ allocation: value })
            }
          >
            <SegmentedItem value="split">Fixed split</SegmentedItem>
            <SegmentedItem value="bandit">Bandit</SegmentedItem>
          </Segmented>
          <span className="text-(--fr-text-muted) leading-[1.6]">
            {experiment.allocation === "split"
              ? "Visitors are shared by each variant's traffic for the whole test. Best for a clean read."
              : `Every variant gets its share of the first ${experimentLimits.minVisitors} visitors, then more traffic goes to the variants that ${experiment.reward === "revenue" ? "earn the most" : "convert"}, so fewer visitors see a loser.`}
          </span>
          {experiment.allocation === "bandit" && (
            <BanditSettings
              className="grid gap-2.5"
              reward={experiment.reward}
              context={experiment.context}
              disabled={started}
              onReward={(reward) => update.mutate({ reward })}
              onContext={(context) => update.mutate({ context })}
            />
          )}
        </div>
      </PanelSection>
      <PanelSection title="Schedule">
        <div className="px-2.5">
          <ScheduleFields
            value={{ startsAt: experiment.startsAt, endsAt: experiment.endsAt }}
            started={started}
            startedAt={experiment.startedAt}
            completed={experiment.status === "completed"}
            onChange={(change) => update.mutate(change)}
          />
        </div>
      </PanelSection>
      {started && <VariantsSection experiment={experiment} />}
      <Feedback error={update.error?.message} />
    </SidePanel>
  );
}

function hasSplitTest(
  content: Record<string, unknown> | undefined,
  id: string,
) {
  return Object.values(content ?? {}).some((node) => {
    const value = node as {
      type?: { resolvedName?: string };
      props?: { experimentId?: string };
    };
    return (
      value.type?.resolvedName === "SplitTest" &&
      value.props?.experimentId === id
    );
  });
}

export default function ExperimentPage() {
  const { experimentId } = useParams({
    from: "/admin/experiments/$experimentId",
  });
  const navigate = useNavigate();
  const query = useQuery(experimentOptions(experimentId));
  const experiment = query.data;
  const page = useQuery({
    ...pageOptions(experiment?.pageId ?? ""),
    enabled: !!experiment,
  });
  const results = useQuery({
    ...resultsOptions(experimentId, experiment?.status ?? "draft"),
    enabled: !!experiment,
  });
  const [completing, setCompleting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [promoted, setPromoted] = useState<Promoted | null>(null);
  const [confirmingStart, setConfirmingStart] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { act, duplicate, destroy, error } = useExperimentMutations({
    onDuplicated: (copy) =>
      void navigate({
        to: "/admin/experiments/$experimentId",
        params: { experimentId: copy.id },
      }),
    onDeleted: () => void navigate({ to: "/admin/experiments" }),
  });
  const shown = useTestPath([experiment?.pageSlug, promoted?.pageSlug]);
  const run = (action: ExperimentAction) =>
    act.mutate(
      { id: experimentId, action },
      { onSuccess: () => setCompleting(false) },
    );
  if (query.isPending) return <Loading />;
  if (query.isError || !experiment)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  const pageReady = page.data?.status === "published";
  const blockMissing =
    experiment.kind === "block" &&
    page.data &&
    !hasSplitTest(page.data.content, experiment.id);
  const startBlocked = !pageReady
    ? "Publish the page before starting the test."
    : blockMissing
      ? "Add a Split test block for this experiment to the page and publish it."
      : null;
  const start = () =>
    startNeedsCheck(experiment)
      ? setConfirmingStart(true)
      : run({ action: "start" });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 max-[1099px]:flex-col max-[1099px]:overflow-y-auto">
      <div className="flex min-w-0 flex-1 flex-col min-[1100px]:min-h-0">
        <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
          <Button
            asChild
            variant="ghost"
            size="icon"
            aria-label="All experiments"
          >
            <Link to="/admin/experiments">
              <ArrowLeft />
            </Link>
          </Button>
          <h1 className="truncate font-[550] text-[12px] text-foreground">
            {experiment.name}
          </h1>
          <ExperimentStatusBadge status={experiment.status} />
          {isSampleData(experiment.id) && <SampleDataBadge />}
          {scheduleCopy(experiment) && (
            <span className="flex items-center gap-1 truncate text-(--fr-text-muted) max-sm:hidden">
              <CalendarClock aria-hidden className="size-3.5 shrink-0" />
              {scheduleCopy(experiment)}
            </span>
          )}
          <span className="flex-1" />
          {experiment.status === "draft" && (
            <Button
              disabled={act.isPending || !!startBlocked}
              title={startBlocked ?? undefined}
              onClick={start}
            >
              <Play />
              Start test
            </Button>
          )}
          {experiment.status === "running" && (
            <Button
              variant="secondary"
              disabled={act.isPending}
              onClick={() => run({ action: "pause" })}
            >
              <Pause />
              Pause
            </Button>
          )}
          {experiment.status === "paused" && (
            <Button
              variant="secondary"
              disabled={act.isPending}
              onClick={() => run({ action: "resume" })}
            >
              <Play />
              Resume
            </Button>
          )}
          {(experiment.status === "running" ||
            experiment.status === "paused") && (
            <Button
              disabled={act.isPending}
              onClick={() => setCompleting(true)}
            >
              <Trophy />
              Complete
            </Button>
          )}
          {experiment.status === "completed" && (
            <Button onClick={() => setPromoting(true)}>
              <Rocket />
              Promote…
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={duplicate.isPending}
                onSelect={() => duplicate.mutate(experimentId)}
              >
                <Copy />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a
                  href={shown.path(experiment.pageSlug)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink />
                  View page
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild disabled={!pageReady}>
                <Link
                  to="/admin/experiments/$experimentId/compare"
                  params={{ experimentId }}
                >
                  <Columns2 />
                  Compare variants
                </Link>
              </DropdownMenuItem>
              {/* A variant over its control, slider or overlay (PRD 110). */}
              <DropdownMenuItem asChild disabled={!pageReady}>
                <Link
                  to="/admin/design/compare"
                  search={{
                    page: experiment.pageId,
                    before: variantSide(experimentId, controlKey),
                    after: variantSide(
                      experimentId,
                      experiment.variants.find(
                        (variant) => variant.key !== controlKey,
                      )?.key ?? "b",
                    ),
                  }}
                >
                  <GitCompareArrows />
                  Compare with control
                </Link>
              </DropdownMenuItem>
              {(experiment.status === "draft" ||
                experiment.status === "completed") && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={destroy.isPending}
                    onSelect={() => setDeleting(true)}
                  >
                    <Trash2 />
                    Delete…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="min-h-0 flex-1 p-5 min-[1100px]:overflow-y-auto">
          <div className="mx-auto grid max-w-[960px] gap-5">
            {promoted && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2.5 rounded-(--fr-radius) bg-tint-dimmed p-3"
              >
                {promoted.published
                  ? `${promoted.variantName} is live: every visitor to ${page.data?.title ?? "the page"} sees it now.`
                  : `${promoted.variantName} is now the page's draft. Review it and publish when you're ready.`}
                <Button asChild className="ml-auto">
                  {promoted.published ? (
                    <a
                      href={shown.path(promoted.pageSlug)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink />
                      View the page
                    </a>
                  ) : (
                    <Link
                      to="/admin/pages/$pageId/edit"
                      params={{ pageId: promoted.pageId }}
                    >
                      <Pencil />
                      Open the draft
                    </Link>
                  )}
                </Button>
              </div>
            )}
            <Feedback error={error} />
            {experiment.status === "draft" ? (
              <DraftPanel experiment={experiment} page={page.data} />
            ) : (
              <ResultsPanel experiment={experiment} />
            )}
          </div>
        </div>
      </div>
      <SetupPanel experiment={experiment} />
      <CompleteDialog
        experiment={experiment}
        suggested={results.data?.suggestedWinnerId ?? null}
        open={completing}
        onOpenChange={setCompleting}
        pending={act.isPending}
        onComplete={(winnerVariantId) =>
          run({ action: "complete", winnerVariantId })
        }
      />
      <PromoteDialog
        experiment={experiment}
        results={results.data}
        page={page.data}
        open={promoting}
        onOpenChange={setPromoting}
        onPromoted={setPromoted}
      />
      <StartAnywayDialog
        experiment={experiment}
        open={confirmingStart}
        onOpenChange={setConfirmingStart}
        onStart={() => run({ action: "start" })}
      />
      <DeleteExperimentDialog
        name={experiment.name}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={() => destroy.mutate(experimentId)}
      />
    </div>
  );
}
