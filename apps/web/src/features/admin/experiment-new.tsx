/*
 * New experiment (PRD 32): a full page rather than a dialog. Start from a
 * template or a blank test, say what changes, build the goal from the event
 * registry, choose how traffic is shared, and see how long it would take
 * from the page's measured conversion rate. Opened from a bundle's editor
 * (`productId`, PRD 93 part D2), it tests the store's product page as that
 * one product shows it: the whole page, no template.
 */
import {
  analyticsLimits,
  type EventExperimentGoal,
  type ExperimentAllocation,
  type ExperimentContext,
  type ExperimentKind,
  type ExperimentReward,
  type ExperimentTemplateId,
  experimentCreateSchema,
  experimentSchema,
  experimentTemplates,
  homeSlug,
  pageIsTestable,
  productPath,
  storePageSlugs,
} from "@repo/contracts";
import {
  Button,
  Feedback,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Textarea,
  Tooltip,
  TooltipProvider,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, CircleHelp } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { conversionOptions } from "../analytics/queries";
import { BanditSettings } from "../experiments/bandit-settings";
import { GoalBuilder, goalProblem } from "../experiments/goal-builder";
import { count, experimentsKey, percent } from "../experiments/queries";
import { type Schedule, ScheduleFields } from "../experiments/schedule";
import { testPageLabel, useTestPath } from "../experiments/test-path";
import { SampleSizeEstimate } from "./experiment-estimate";
import { selectClass } from "./experiments";
import { pagesOptions } from "./queries";

const defaultGoal: EventExperimentGoal = {
  type: "events",
  match: "any",
  events: [{ name: "account.created" }],
};

function Help({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip
      side="right"
      content={<div className="max-w-[280px] leading-[1.5]">{children}</div>}
    >
      <button
        type="button"
        aria-label={label}
        className="inline-grid size-4 place-content-center rounded-full text-(--fr-text-muted) hover:text-foreground focus-visible:text-foreground"
      >
        <CircleHelp className="size-3.5" />
      </button>
    </Tooltip>
  );
}

function Section({
  title,
  help,
  hint,
  children,
}: {
  title: string;
  help?: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="grid gap-3 border-border border-t py-5 first:border-t-0 first:pt-0"
    >
      <div className="grid gap-1">
        <h2 className="flex items-center gap-1.5 font-[550] text-foreground">
          {title}
          {help && <Help label={`About ${title.toLowerCase()}`}>{help}</Help>}
        </h2>
        {hint && <p className="text-muted-foreground leading-[1.6]">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Choice({
  selected,
  title,
  help,
  children,
  onSelect,
}: {
  selected: boolean;
  title: string;
  help: ReactNode;
  children: ReactNode;
  onSelect: () => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a card with its own help button inside
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={`grid cursor-pointer content-start gap-1.5 rounded-(--fr-radius) border p-3 outline-none focus-visible:border-(--fr-input-border-active) ${
        selected
          ? "border-(--fr-input-border-active) bg-(--fr-input)"
          : "border-border hover:bg-(--fr-input)"
      }`}
    >
      <span className="flex items-center gap-1.5 font-[550] text-foreground">
        {title}
        {/* Help opens on hover or focus without choosing the card. */}
        <span onClickCapture={(event) => event.stopPropagation()}>
          <Help label={`About ${title.toLowerCase()}`}>{help}</Help>
        </span>
      </span>
      <span className="text-muted-foreground leading-[1.6]">{children}</span>
    </div>
  );
}

export default function NewExperimentPage() {
  const search = useSearch({ from: "/admin/experiments/new" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pages = useQuery(pagesOptions);
  // One product's page: the store's product page, as it shows that product.
  const forProduct = search.productId ?? null;
  const testable =
    pages.data?.pages.filter((page) =>
      forProduct
        ? page.slug === storePageSlugs.product
        : pageIsTestable(page.slug),
    ) ?? [];
  const templatePage = (id: ExperimentTemplateId | "") => {
    const slug = id === "pricing" ? "pricing" : id ? homeSlug : null;
    return testable.find((item) => item.slug === slug)?.id ?? "";
  };

  const [templateId, setTemplateId] = useState<ExperimentTemplateId | "">(
    forProduct ? "" : (search.template ?? ""),
  );
  const [templateText, setTemplateText] = useState(
    search.template === "pricing" ? "Most popular" : "",
  );
  const [name, setName] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [chosenPage, setPageId] = useState(search.pageId ?? "");
  const [kind, setKind] = useState<ExperimentKind>("page");
  const [goal, setGoal] = useState<EventExperimentGoal>(defaultGoal);
  const [allocation, setAllocation] = useState<ExperimentAllocation>("split");
  const [reward, setReward] = useState<ExperimentReward>("conversions");
  const [context, setContext] = useState<ExperimentContext>(null);
  const [schedule, setSchedule] = useState<Schedule>({
    startsAt: null,
    endsAt: null,
  });
  const [sampleDays, setSampleDays] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const template = templateId ? experimentTemplates[templateId] : null;
  const pageId =
    (testable.some((item) => item.id === chosenPage) && chosenPage) ||
    templatePage(templateId) ||
    testable.find((item) => item.slug === homeSlug)?.id ||
    testable[0]?.id ||
    "";
  const page = testable.find((item) => item.id === pageId);
  // The course page is every course's: a published one's address stands
  // in for it (PRD 99, part B2).
  const shown = useTestPath(testable.map((item) => item.slug));
  const ctaGoal = templateId === "cta";

  // The page's conversion rate for this goal, measured over the last four
  // weeks, fills the estimate when enough visitors have been seen.
  // Measured after a pause in editing, not on every keystroke.
  const [measuredGoal, setMeasuredGoal] = useState(goal);
  useEffect(() => {
    const timer = setTimeout(() => setMeasuredGoal(goal), 400);
    return () => clearTimeout(timer);
  }, [goal]);
  const measurable = page && !ctaGoal && !goalProblem(measuredGoal);
  const baseline = useQuery(
    conversionOptions(
      measurable
        ? {
            path:
              forProduct && search.product
                ? productPath(search.product)
                : shown.path(page.slug),
            goal: { match: measuredGoal.match, events: measuredGoal.events },
            days: analyticsLimits.baselineDays,
          }
        : null,
    ),
  );
  const measured = measurable ? baseline.data : undefined;
  const usable = measured?.reliable && measured.rate > 0;

  const create = useMutation({
    mutationFn: (input: unknown) =>
      post("/api/admin/experiments", experimentSchema, input),
    onSuccess: (experiment) => {
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
      void navigate({
        to: "/admin/experiments/$experimentId",
        params: { experimentId: experiment.id },
      });
    },
  });

  if (pages.isError)
    return (
      <div className="p-5">
        <QueryError error={pages.error} retry={() => pages.refetch()} />
      </div>
    );
  if (!pages.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-12.75 shrink-0 items-center gap-2.5 border-border border-b px-2.5">
          <Button variant="ghost" size="icon" asChild>
            <Link to="/admin/experiments" aria-label="Back to experiments">
              <ArrowLeft />
            </Link>
          </Button>
          <h1 className="font-[550] text-[12px] text-foreground">
            New experiment
          </h1>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <form
            className="mx-auto grid max-w-[680px] px-5 py-6"
            onSubmit={(event) => {
              event.preventDefault();
              const problem =
                !name.trim() && !template
                  ? "Give the test a name."
                  : ctaGoal
                    ? null
                    : goalProblem(goal);
              if (problem) return setError(problem);
              const parsed = experimentCreateSchema.safeParse({
                name: name.trim() || (template ? `${template.label} test` : ""),
                hypothesis,
                kind: template || forProduct ? "page" : kind,
                pageId,
                ...(forProduct ? { productId: forProduct } : {}),
                goal,
                allocation,
                // Bandit settings; a fixed split keeps the defaults.
                ...(allocation === "bandit"
                  ? {
                      reward,
                      context,
                    }
                  : {}),
                ...schedule,
                ...(templateId
                  ? { template: { id: templateId, text: templateText } }
                  : {}),
              });
              if (!parsed.success)
                return setError(
                  parsed.error.issues[0]?.message ?? "Check the experiment",
                );
              setError(null);
              create.mutate(parsed.data);
            }}
          >
            <p className="pb-5 text-muted-foreground leading-[1.6]">
              It starts as a draft with a control and one variant. Nothing
              changes for visitors until you start it, or until the start time
              you schedule.
              {forProduct &&
                ` It tests the store's product page for this one product only${search.product ? ` (${productPath(search.product)})` : ""}: each variant is a whole copy of the page, and every other product keeps the page as it is.`}
            </p>

            {!forProduct && (
              <Section
                title="Start from"
                hint="A template builds Variant B for you from the published page."
              >
                <select
                  aria-label="Start from"
                  data-tour="experiment-template"
                  className={selectClass}
                  value={templateId}
                  onChange={(event) => {
                    const id = event.target.value as ExperimentTemplateId | "";
                    setTemplateId(id);
                    setTemplateText(id === "pricing" ? "Most popular" : "");
                    const suggested = templatePage(id);
                    if (suggested) setPageId(suggested);
                  }}
                >
                  <option value="">A blank test</option>
                  {Object.entries(experimentTemplates).map(([id, item]) => (
                    <option key={id} value={id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                {template && (
                  <Field label={template.textLabel} hint={template.description}>
                    <Input
                      placeholder={template.placeholder}
                      value={templateText}
                      maxLength={200}
                      onChange={(event) => setTemplateText(event.target.value)}
                    />
                  </Field>
                )}
              </Section>
            )}

            <Section title="The test">
              <Field label="Name">
                <Input
                  autoFocus
                  placeholder={
                    template
                      ? `${template.label} test`
                      : "Shorter hero headline"
                  }
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field
                label="Hypothesis"
                hint="What you expect and why. It's kept with the results."
              >
                <Textarea
                  rows={2}
                  placeholder="A shorter headline gets more visitors to sign up because the offer is clearer."
                  value={hypothesis}
                  onChange={(event) => setHypothesis(event.target.value)}
                />
              </Field>
              <Field label="Page">
                <select
                  className={selectClass}
                  value={pageId}
                  onChange={(event) => setPageId(event.target.value)}
                >
                  {testable.map((item) => (
                    <option key={item.id} value={item.id}>
                      {testPageLabel(item, shown.course)}
                    </option>
                  ))}
                </select>
              </Field>
            </Section>

            {!template && !forProduct && (
              <Section
                title="What changes"
                help={
                  <>
                    <b>The whole page</b>: each variant is a full copy of the
                    page that you edit freely. Best for layout or story changes.
                    <br />
                    <br />
                    <b>One section</b>: put a Split test block on the page
                    around the part you're testing; each variant is one arm of
                    it. The rest of the page stays shared, so other edits reach
                    every visitor.
                  </>
                }
              >
                <Segmented
                  type="single"
                  aria-label="What changes"
                  value={kind}
                  onValueChange={(value) =>
                    value && setKind(value as ExperimentKind)
                  }
                >
                  <SegmentedItem value="page">The whole page</SegmentedItem>
                  <SegmentedItem value="block">One section</SegmentedItem>
                </Segmented>
              </Section>
            )}

            <Section
              title="Goal"
              help={
                <>
                  A conversion is a visitor who, after first seeing the test,
                  does what you pick here. Events come from the registry the
                  product already records: page views, link clicks, sign-ups,
                  payments. Pick several and choose whether any or all of them
                  must happen. Server events such as sign-ups count once the
                  visitor signs in.
                </>
              }
            >
              {ctaGoal ? (
                <p className="text-muted-foreground leading-[1.6]">
                  Clicks on the button being tested, wherever it links.
                </p>
              ) : (
                <GoalBuilder goal={goal} onChange={setGoal} />
              )}
            </Section>

            <Section title="Traffic">
              <div
                role="radiogroup"
                aria-label="Traffic"
                className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1"
              >
                <Choice
                  title="Fixed split"
                  selected={allocation === "split"}
                  onSelect={() => setAllocation("split")}
                  help={
                    <>
                      Every visitor has the same chance of each variant (or the
                      weights you set) for the whole test. The cleanest read of
                      which variant is better, and what the significance numbers
                      assume. Use it when you need a trustworthy answer.
                    </>
                  }
                >
                  The same share for each variant until you stop. Best for a
                  clear, defensible winner.
                </Choice>
                <Choice
                  title="Multi-armed bandit"
                  selected={allocation === "bandit"}
                  onSelect={() => setAllocation("bandit")}
                  help={
                    <>
                      Starts even, then sends more visitors to whichever variant
                      is converting better (Thompson sampling), so fewer people
                      see a loser. It earns more during the test but takes
                      longer to prove a winner, and early luck can steer
                      traffic. Use it for short promotions or when conversions
                      matter more than certainty.
                    </>
                  }
                >
                  Shifts visitors toward the variant that's winning. Fewer lost
                  conversions, slower certainty.
                </Choice>
              </div>
              {allocation === "bandit" && (
                <BanditSettings
                  className="grid gap-3 sm:grid-cols-2"
                  reward={reward}
                  context={context}
                  onReward={setReward}
                  onContext={setContext}
                />
              )}
            </Section>

            <section
              aria-label="How long it takes"
              className="border-border border-t py-5"
            >
              <SampleSizeEstimate
                key={
                  usable && measured
                    ? `${measured.rate}:${measured.visitors}`
                    : "default"
                }
                onDays={setSampleDays}
                baseline={
                  usable && measured
                    ? { rate: measured.rate, perDay: measured.visitorsPerDay }
                    : null
                }
              >
                <span className="text-muted-foreground leading-[1.6]">
                  {ctaGoal || !page
                    ? "Enter the rate the page converts at today."
                    : !measured
                      ? baseline.isFetching
                        ? "Measuring this page…"
                        : "Enter the rate the page converts at today."
                      : usable
                        ? `Measured over the last ${measured.days} days: ${percent(measured.rate)} of ${count(measured.visitors)} visitors, about ${count(Math.round(measured.visitorsPerDay))} a day. Change it if you know better.`
                        : `Only ${count(measured.visitors)} ${measured.visitors === 1 ? "visitor" : "visitors"} seen on ${shown.path(page.slug)} in ${measured.days} days, too few to measure (${analyticsLimits.baselineMinVisitors} needed), so this starts at 3%.`}
                </span>
              </SampleSizeEstimate>
            </section>

            <Section
              title="Schedule"
              help={
                <>
                  A scheduled test starts by itself at the start time, once the
                  page (and, for one section, every variant) is published. At
                  the stop time it pauses, so you can pick a winner; resume it
                  to keep counting.
                </>
              }
            >
              <ScheduleFields
                value={schedule}
                sampleDays={sampleDays}
                onChange={(change) =>
                  setSchedule((current) => ({ ...current, ...change }))
                }
              />
            </Section>

            <div className="grid gap-3 border-border border-t pt-5">
              <Feedback error={error ?? create.error?.message} />
              <div className="flex justify-end gap-2">
                <Button variant="secondary" asChild>
                  <Link to="/admin/experiments">Cancel</Link>
                </Button>
                <Button
                  type="submit"
                  disabled={create.isPending || testable.length === 0}
                >
                  Create draft
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </TooltipProvider>
  );
}
