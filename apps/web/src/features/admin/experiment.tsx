import {
  type Experiment,
  type ExperimentAction,
  type ExperimentResults,
  experimentApplySchema,
  experimentLimits,
  experimentSchema,
  pagePath,
  toEventGoal,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChanceMeter,
  ChartLegend,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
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
  Download,
  ExternalLink,
  Pause,
  Pencil,
  Play,
  Trophy,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import {
  dayRange,
  downloadText,
  resultsCsv,
  resultsCsvName,
} from "../experiments/export";
import { GoalBuilder, goalProblem } from "../experiments/goal-builder";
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
  shortDay,
  signedPercent,
  variantInputs,
} from "../experiments/queries";
import { ExperimentStatusBadge } from "./experiments";
import { pageOptions } from "./queries";

const keys = "abcdefgh";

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
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-4 gap-2.5 max-lg:grid-cols-2">
        <Metric label="Visitors" value={count(visitors)} />
        <Metric label="Conversions" value={count(conversions)} />
        <Metric
          label="Conversion rate"
          value={visitors ? percent(conversions / visitors) : "—"}
        />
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
        className="flex items-start gap-2.5 rounded-(--fr-radius) bg-(--fr-input) p-3 leading-[1.6]"
      >
        <Trophy className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted)" />
        {suggested ? (
          <span>
            <strong className="font-[550]">{suggested.name}</strong> is{" "}
            {percent(suggested.best, 0)} likely to be the best variant
            {suggested.uplift !== null &&
              `, ${signedPercent(suggested.uplift)} against the control`}
            . You can complete the test and apply it.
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
        <h2 className="font-[550] text-foreground">Variants</h2>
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
                <TableHead className="text-right">Uplift</TableHead>
                <TableHead className="min-w-28">Beats control</TableHead>
                <TableHead className="min-w-28">Best</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.variants.map((variant, index) => (
                <TableRow key={variant.variantId}>
                  <TableCell>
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
            {experiment.allocation === "bandit"
              ? "Share of new visitors now (the bandit moves it toward the variants that are winning)"
              : "Share of new visitors"}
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
      </section>
    </div>
  );
}

function evenWeights(n: number) {
  const base = Math.floor(100 / n);
  return Array.from({ length: n }, (_, i) =>
    i === 0 ? 100 - base * (n - 1) : base,
  );
}

function VariantsSection({ experiment }: { experiment: Experiment }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const locked = experiment.status !== "draft";
  const [draft, setDraft] = useState(() => variantInputs(experiment.variants));
  useEffect(
    () => setDraft(variantInputs(experiment.variants)),
    [experiment.variants],
  );
  const total = draft.reduce((sum, variant) => sum + variant.weight, 0);
  const dirty =
    JSON.stringify(draft) !==
    JSON.stringify(variantInputs(experiment.variants));
  const save = useMutation({
    mutationFn: () => saveVariants(experiment, draft),
    onSuccess: (saved) => {
      queryClient.setQueryData(
        experimentOptions(experiment.id).queryKey,
        saved,
      );
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
    },
  });
  const update = (index: number, change: Partial<(typeof draft)[number]>) =>
    setDraft((list) =>
      list.map((variant, i) =>
        i === index ? { ...variant, ...change } : variant,
      ),
    );
  const relabel = (list: typeof draft) =>
    list.map((variant, i) => ({ ...variant, key: keys[i] ?? "h" }));
  const preview = (key: string) =>
    `${pagePath(experiment.pageSlug)}?experiment=${encodeURIComponent(experiment.id)}&variant=${key}`;
  return (
    <PanelSection
      title="Variants"
      onAction={
        locked || draft.length >= experimentLimits.variants
          ? undefined
          : () =>
              setDraft((list) => {
                const next = relabel([
                  ...list,
                  {
                    key: "h",
                    name: `Variant ${keys[list.length]?.toUpperCase()}`,
                    weight: 0,
                  },
                ]);
                const weights = evenWeights(next.length);
                return next.map((variant, i) => ({
                  ...variant,
                  weight: weights[i] ?? 0,
                }));
              })
      }
      actionLabel="Add variant"
    >
      <div className="grid gap-1.5 px-2.5">
        {draft.map(({ id: savedId, ...variant }, index) => (
          <div
            key={savedId ?? `new-${variant.key}`}
            className="flex items-center gap-1.5"
          >
            <SeriesSwatch index={index} />
            <Input
              aria-label={`Name of variant ${variant.key.toUpperCase()}`}
              value={variant.name}
              disabled={locked}
              onChange={(event) => update(index, { name: event.target.value })}
              className="flex-1"
            />
            {experiment.allocation === "split" && (
              <div className="relative w-14 shrink-0">
                <Input
                  aria-label={`Traffic for ${variant.name}`}
                  type="number"
                  min={0}
                  max={100}
                  value={variant.weight}
                  disabled={locked}
                  onChange={(event) =>
                    update(index, {
                      weight: Math.max(
                        0,
                        Math.min(100, Math.round(Number(event.target.value))),
                      ),
                    })
                  }
                  className="pr-4 text-right tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-(--fr-text-muted)">
                  %
                </span>
              </div>
            )}
            {experiment.kind === "page" && index > 0 && savedId && !locked && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Edit ${variant.name}`}
                title="Edit in the editor"
                disabled={dirty}
                onClick={() =>
                  void navigate({
                    to: "/admin/experiments/$experimentId/variants/$variantId/edit",
                    params: {
                      experimentId: experiment.id,
                      variantId: savedId,
                    },
                  })
                }
              >
                <Pencil />
              </Button>
            )}
            {(locked || experiment.kind === "block") && (
              <Button
                asChild
                variant="ghost"
                size="icon"
                aria-label={`Preview ${variant.name}`}
                title="Preview on the site"
              >
                <a href={preview(variant.key)} target="_blank" rel="noreferrer">
                  <ExternalLink />
                </a>
              </Button>
            )}
            {!locked && index > 0 && draft.length > 2 && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${variant.name}`}
                onClick={() =>
                  setDraft((list) => {
                    const next = relabel(list.filter((_, i) => i !== index));
                    const weights = evenWeights(next.length);
                    return next.map((item, i) => ({
                      ...item,
                      weight: weights[i] ?? 0,
                    }));
                  })
                }
              >
                <X />
              </Button>
            )}
          </div>
        ))}
        {!locked && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {experiment.allocation === "split" && (
              <span
                className={
                  total === 100 ? "text-(--fr-text-muted)" : "text-destructive"
                }
              >
                {total}% of 100%
              </span>
            )}
            <span className="flex-1" />
            {experiment.allocation === "split" && (
              <Button
                variant="secondary"
                onClick={() => {
                  const weights = evenWeights(draft.length);
                  setDraft((list) =>
                    list.map((variant, i) => ({
                      ...variant,
                      weight: weights[i] ?? 0,
                    })),
                  );
                }}
              >
                Even split
              </Button>
            )}
            <Button
              disabled={!dirty || save.isPending || total !== 100}
              onClick={() => save.mutate()}
            >
              Save variants
            </Button>
          </div>
        )}
        {dirty && experiment.kind === "page" && (
          <span className="text-(--fr-text-muted)">
            Save before editing a variant's page.
          </span>
        )}
        <Feedback error={save.error?.message} />
        {locked ? (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Variants are locked once a test starts, so every visitor in the
            results saw the same versions.
          </p>
        ) : experiment.kind === "page" ? (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            The control is the page as published. Edit each variant's copy of
            the page in the editor.
          </p>
        ) : (
          <p className="text-(--fr-text-muted) leading-[1.6]">
            In the page editor, insert a Split test block, choose this
            experiment in its settings and build each arm. Publish the page
            before you start.
          </p>
        )}
      </div>
    </PanelSection>
  );
}

function SetupPanel({ experiment }: { experiment: Experiment }) {
  const queryClient = useQueryClient();
  const started = experiment.status !== "draft";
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
            <span>{goalCopy(experiment.goal)}</span>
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
              ? "Visitors are shared by the weights below for the whole test. Best for a clean read."
              : `Every variant gets its share of the first ${experimentLimits.minVisitors} visitors, then more traffic goes to the variants that convert, so fewer visitors see a loser.`}
          </span>
        </div>
      </PanelSection>
      <VariantsSection experiment={experiment} />
      <Feedback error={update.error?.message} />
    </SidePanel>
  );
}

function CompleteDialog({
  experiment,
  suggested,
  open,
  onOpenChange,
  onComplete,
  pending,
}: {
  experiment: Experiment;
  suggested: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete: (winnerVariantId: string | null) => void;
  pending: boolean;
}) {
  const [winner, setWinner] = useState<string | null>(suggested);
  useEffect(() => setWinner(suggested), [suggested]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[400px]">
        <div className="grid gap-1">
          <DialogTitle>Complete the test</DialogTitle>
          <DialogDescription>
            Visitors stop being counted. Everyone sees the variant you choose
            until you apply it to the page.
          </DialogDescription>
        </div>
        <div role="radiogroup" aria-label="Winner" className="grid gap-1">
          {[
            ...experiment.variants.map((v) => ({ id: v.id, name: v.name })),
            { id: null, name: "No winner (keep the control)" },
          ].map((option, index) => (
            <label
              key={option.id ?? "none"}
              className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-(--fr-input)"
            >
              <input
                type="radio"
                name="winner"
                checked={winner === option.id}
                onChange={() => setWinner(option.id)}
              />
              {option.id && <SeriesSwatch index={index} />}
              {option.name}
              {option.id === suggested && (
                <Badge variant="tint">Suggested</Badge>
              )}
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={() => onComplete(winner)}>
            Complete test
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
  const queryClient = useQueryClient();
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
  const refresh = (saved: Experiment) => {
    queryClient.setQueryData(experimentOptions(experimentId).queryKey, saved);
    void queryClient.invalidateQueries({ queryKey: experimentsKey });
  };
  const act = useMutation({
    mutationFn: (action: ExperimentAction) =>
      post(`${experimentPath(experimentId)}/action`, experimentSchema, action),
    onSuccess: (saved) => {
      refresh(saved);
      setCompleting(false);
    },
  });
  const apply = useMutation({
    mutationFn: () =>
      post(`${experimentPath(experimentId)}/apply`, experimentApplySchema),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin", "pages"] }),
  });
  const destroy = useMutation({
    mutationFn: () => remove(experimentPath(experimentId)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
      void navigate({ to: "/admin/experiments" });
    },
  });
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
          <span className="flex-1" />
          {experiment.status === "draft" && (
            <Button
              disabled={act.isPending || !!startBlocked}
              title={startBlocked ?? undefined}
              onClick={() => act.mutate({ action: "start" })}
            >
              <Play />
              Start test
            </Button>
          )}
          {experiment.status === "running" && (
            <Button
              variant="secondary"
              disabled={act.isPending}
              onClick={() => act.mutate({ action: "pause" })}
            >
              <Pause />
              Pause
            </Button>
          )}
          {experiment.status === "paused" && (
            <Button
              variant="secondary"
              disabled={act.isPending}
              onClick={() => act.mutate({ action: "resume" })}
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
          {experiment.status === "completed" && experiment.winnerVariantId && (
            <Button
              disabled={apply.isPending || apply.isSuccess}
              onClick={() => apply.mutate()}
            >
              {apply.isSuccess
                ? "Applied to the draft"
                : "Apply winner to page"}
            </Button>
          )}
          {(experiment.status === "draft" ||
            experiment.status === "completed") && (
            <ConfirmAction
              title={`Delete "${experiment.name}"?`}
              description="The experiment and its results are removed. The page stays as it is."
              confirmLabel="Delete experiment"
              disabled={destroy.isPending}
              onConfirm={() => destroy.mutate()}
            >
              Delete
            </ConfirmAction>
          )}
        </div>
        <div className="min-h-0 flex-1 p-5 min-[1100px]:overflow-y-auto">
          <div className="mx-auto grid max-w-[960px] gap-5">
            {startBlocked && experiment.status === "draft" && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2.5 rounded-(--fr-radius) bg-(--fr-warning)/10 p-3 text-(--fr-warning)"
              >
                {startBlocked}
                <Button asChild variant="secondary" className="ml-auto">
                  <Link
                    to="/admin/pages/$pageId/edit"
                    params={{ pageId: experiment.pageId }}
                  >
                    Open the page
                  </Link>
                </Button>
              </div>
            )}
            {apply.isSuccess && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2.5 rounded-(--fr-radius) bg-tint-dimmed p-3"
              >
                The winning variant is now the page's draft. Review it and
                publish when you're ready.
                <Button asChild className="ml-auto">
                  <Link
                    to="/admin/pages/$pageId/edit"
                    params={{ pageId: experiment.pageId }}
                  >
                    <Pencil />
                    Open the draft
                  </Link>
                </Button>
              </div>
            )}
            <Feedback
              error={
                act.error?.message ??
                apply.error?.message ??
                destroy.error?.message
              }
            />
            <ResultsPanel experiment={experiment} />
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
          act.mutate({ action: "complete", winnerVariantId })
        }
      />
    </div>
  );
}
