/*
 * New experiment (PRD 32, 158): a full page rather than a dialog. Start from
 * template cards or a blank test, pick one or multiple target pages via
 * searchable Combobox, build the goal from the event registry, choose how
 * traffic is shared, see how long it would take from the page's measured
 * conversion rate, and optionally jump straight into editing Variant B.
 * Opened from a bundle's editor (`productId`, PRD 93 part D2), it tests the
 * store's product page as that one product shows it: the whole page, no
 * template.
 */
import {
  analyticsLimits,
  controlKey,
  type EventExperimentGoal,
  type Experiment,
  type ExperimentAllocation,
  type ExperimentContext,
  type ExperimentCreate,
  type ExperimentKind,
  type ExperimentReward,
  type ExperimentTemplateId,
  experimentCreateSchema,
  experimentLimits,
  experimentSchema,
  experimentTemplates,
  homeSlug,
  pageIsTestable,
  productPath,
  storePageSlugs,
} from "@repo/contracts";
import {
  Button,
  Combobox,
  Feedback,
  Field,
  Input,
  MultiCombobox,
  RadioCards,
  Segmented,
  SegmentedItem,
  Textarea,
  Tooltip,
  TooltipProvider,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowLeft,
  CircleHelp,
  FlaskConical,
  MousePointerClick,
  Pencil,
  Tag,
  Type,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { conversionOptions } from "../analytics/queries";
import { BanditSettings } from "../experiments/bandit-settings";
import { GoalBuilder, goalProblem } from "../experiments/goal-builder";
import { buildTestablePageOptions } from "../experiments/page-options";
import { count, experimentsKey, percent } from "../experiments/queries";
import { type Schedule, ScheduleFields } from "../experiments/schedule";
import { useTestPath } from "../experiments/test-path";
import { SampleSizeEstimate } from "./experiment-estimate";
import { pagesOptions } from "./queries";

const defaultGoal: EventExperimentGoal = {
  type: "events",
  match: "any",
  events: [{ name: "account.created" }],
};

type PageScope = "single" | "multiple";
type SubmitIntent = "draft" | "edit-variant";

type CreatePayload = {
  pageId: string;
  pageTitle: string;
  body: ExperimentCreate;
};

type CreateBatchResult = {
  intent: SubmitIntent;
  created: Experiment[];
  failed: { pageId: string; pageTitle: string; message: string }[];
};

const templateIcons: Record<ExperimentTemplateId, ReactNode> = {
  headline: <Type />,
  cta: <MousePointerClick />,
  pricing: <Tag />,
};

function experimentNameForPage(
  baseName: string,
  pageTitle: string,
  multiple: boolean,
) {
  if (!multiple) return baseName;
  const full = `${baseName} — ${pageTitle}`;
  if (full.length <= experimentLimits.name) return full;
  return full.slice(0, experimentLimits.name).trimEnd();
}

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
  const testable = useMemo(
    () =>
      pages.data?.pages.filter((page) =>
        forProduct
          ? page.slug === storePageSlugs.product
          : pageIsTestable(page.slug),
      ) ?? [],
    [pages.data, forProduct],
  );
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
  const [pageScope, setPageScope] = useState<PageScope>("single");
  const [chosenPage, setPageId] = useState(search.pageId ?? "");
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>(() =>
    search.pageId ? [search.pageId] : [],
  );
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
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const template = templateId ? experimentTemplates[templateId] : null;
  const allowMultiPage = !template && !forProduct;
  const effectiveScope: PageScope = allowMultiPage ? pageScope : "single";
  const pageId =
    (testable.some((item) => item.id === chosenPage) && chosenPage) ||
    templatePage(templateId) ||
    testable.find((item) => item.slug === homeSlug)?.id ||
    testable[0]?.id ||
    "";
  const singlePage = testable.find((item) => item.id === pageId);
  const multiPages = useMemo(() => {
    const byId = new Map(testable.map((item) => [item.id, item]));
    return selectedPageIds
      .map((id) => byId.get(id))
      .filter((item): item is (typeof testable)[number] => Boolean(item));
  }, [testable, selectedPageIds]);
  const targetPages =
    effectiveScope === "multiple" ? multiPages : singlePage ? [singlePage] : [];
  const measuredPage = targetPages.length === 1 ? targetPages[0] : undefined;

  // The course page is every course's: a published one's address stands
  // in for it (PRD 99, part B2).
  const shown = useTestPath(testable.map((item) => item.slug));
  const pageOptions = useMemo(
    () => buildTestablePageOptions(testable, shown.course),
    [testable, shown.course],
  );
  const ctaGoal = templateId === "cta";
  const effectiveKind: ExperimentKind = template || forProduct ? "page" : kind;
  const canEditVariantDirectly =
    targetPages.length === 1 && effectiveKind === "page";

  // The page's conversion rate for this goal, measured over the last four
  // weeks, fills the estimate when enough visitors have been seen.
  // Measured after a pause in editing, not on every keystroke.
  const [measuredGoal, setMeasuredGoal] = useState(goal);
  useEffect(() => {
    const timer = setTimeout(() => setMeasuredGoal(goal), 400);
    return () => clearTimeout(timer);
  }, [goal]);
  const measurable = Boolean(
    measuredPage && !ctaGoal && !goalProblem(measuredGoal),
  );
  const baseline = useQuery(
    conversionOptions(
      measurable && measuredPage
        ? {
            path:
              forProduct && search.product
                ? productPath(search.product)
                : shown.path(measuredPage.slug),
            goal: { match: measuredGoal.match, events: measuredGoal.events },
            days: analyticsLimits.baselineDays,
          }
        : null,
    ),
  );
  const measured = measurable ? baseline.data : undefined;
  const usable = measured?.reliable && measured.rate > 0;

  const create = useMutation({
    mutationFn: async ({
      payloads,
      intent,
    }: {
      payloads: CreatePayload[];
      intent: SubmitIntent;
    }): Promise<CreateBatchResult> => {
      if (payloads.length === 1) {
        const only = payloads[0];
        if (!only) return { intent, created: [], failed: [] };
        const experiment = await post(
          "/api/admin/experiments",
          experimentSchema,
          only.body,
        );
        return { intent, created: [experiment], failed: [] };
      }
      const created: Experiment[] = [];
      const failed: CreateBatchResult["failed"] = [];
      setProgress({ done: 0, total: payloads.length });
      try {
        for (const [index, item] of payloads.entries()) {
          setProgress({ done: index + 1, total: payloads.length });
          try {
            const experiment = await post(
              "/api/admin/experiments",
              experimentSchema,
              item.body,
            );
            created.push(experiment);
          } catch (err) {
            failed.push({
              pageId: item.pageId,
              pageTitle: item.pageTitle,
              message:
                err instanceof Error ? err.message : "Could not create draft",
            });
          }
        }
      } finally {
        setProgress(null);
      }
      return { intent, created, failed };
    },
    onSuccess: ({ intent, created, failed }) => {
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
      if (failed.length > 0) {
        if (created.length > 0) {
          toast.success(
            `Created ${created.length} of ${created.length + failed.length} draft experiments`,
          );
        }
        setSelectedPageIds(failed.map((item) => item.pageId));
        setError(
          `Couldn't create ${failed.length === 1 ? "1 draft" : `${failed.length} drafts`}: ${failed
            .map((item) => `${item.pageTitle} (${item.message})`)
            .join(", ")}`,
        );
        return;
      }
      const single = created.length === 1 ? created[0] : undefined;
      if (single) {
        const experiment = single;
        if (intent === "edit-variant" && experiment.kind === "page") {
          const variantB =
            experiment.variants.find((variant) => variant.key !== controlKey) ??
            experiment.variants[1];
          if (variantB) {
            void navigate({
              to: "/admin/experiments/$experimentId/variants/$variantId/edit",
              params: { experimentId: experiment.id, variantId: variantB.id },
            });
            return;
          }
        }
        void navigate({
          to: "/admin/experiments/$experimentId",
          params: { experimentId: experiment.id },
        });
        return;
      }
      toast.success(`Created ${created.length} draft experiments`);
      void navigate({
        to: "/admin/experiments",
        search: { status: "draft" },
      });
    },
  });

  const submit = (intent: SubmitIntent) => {
    const baseName = name.trim() || (template ? `${template.label} test` : "");
    const problem = !baseName
      ? "Give the test a name."
      : targetPages.length === 0
        ? "Pick at least one page to test."
        : ctaGoal
          ? null
          : goalProblem(goal);
    if (problem) return setError(problem);

    const multiple = targetPages.length > 1;
    const payloads: CreatePayload[] = [];
    for (const target of targetPages) {
      const parsed = experimentCreateSchema.safeParse({
        name: experimentNameForPage(baseName, target.title, multiple),
        hypothesis,
        kind: effectiveKind,
        pageId: target.id,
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
      if (!parsed.success) {
        return setError(
          parsed.error.issues[0]?.message ?? "Check the experiment",
        );
      }
      payloads.push({
        pageId: target.id,
        pageTitle: target.title,
        body: parsed.data,
      });
    }
    setError(null);
    create.mutate({ payloads, intent });
  };

  const templateCards = useMemo(
    () => [
      {
        value: "blank",
        label: "A blank test",
        description:
          "Start from a copy of the page (or one section) and edit Variant B freely.",
        icon: <FlaskConical />,
      },
      ...(
        Object.entries(experimentTemplates) as [
          ExperimentTemplateId,
          (typeof experimentTemplates)[ExperimentTemplateId],
        ][]
      ).map(([id, item]) => ({
        value: id,
        label: item.label,
        description: item.description,
        icon: templateIcons[id],
      })),
    ],
    [],
  );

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

  const previewBaseName = name.trim() || "Shorter hero headline";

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
              submit(canEditVariantDirectly ? "edit-variant" : "draft");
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
                hint="Pick a blank test to edit freely, or a template that writes Variant B for you."
              >
                <RadioCards
                  aria-label="Start from"
                  data-tour="experiment-template"
                  columns={2}
                  value={templateId || "blank"}
                  onValueChange={(value) => {
                    const id =
                      value === "blank" ? "" : (value as ExperimentTemplateId);
                    setTemplateId(id);
                    setTemplateText(id === "pricing" ? "Most popular" : "");
                    if (id) {
                      setPageScope("single");
                      const suggested = templatePage(id);
                      if (suggested) setPageId(suggested);
                    }
                  }}
                  options={templateCards}
                />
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
              {allowMultiPage && (
                <Field label="Target pages" htmlFor="experiment-page-scope">
                  <Segmented
                    id="experiment-page-scope"
                    type="single"
                    aria-label="Target pages"
                    value={pageScope}
                    onValueChange={(value) => {
                      if (!value) return;
                      const next = value as PageScope;
                      setPageScope(next);
                      if (
                        next === "multiple" &&
                        selectedPageIds.length === 0 &&
                        pageId
                      ) {
                        setSelectedPageIds([pageId]);
                      } else if (
                        next === "single" &&
                        selectedPageIds[0] &&
                        !chosenPage
                      ) {
                        setPageId(selectedPageIds[0]);
                      }
                    }}
                  >
                    <SegmentedItem value="single">One page</SegmentedItem>
                    <SegmentedItem value="multiple">
                      Multiple pages
                    </SegmentedItem>
                  </Segmented>
                </Field>
              )}
              {effectiveScope === "single" ? (
                <Field label="Page" htmlFor="experiment-page">
                  <Combobox
                    id="experiment-page"
                    ariaLabel="Page"
                    options={pageOptions}
                    value={pageId}
                    onValueChange={setPageId}
                    placeholder="Choose a page…"
                    searchPlaceholder="Search pages by title or /slug…"
                    emptyText="No matching pages."
                  />
                </Field>
              ) : (
                <Field
                  label="Pages"
                  htmlFor="experiment-pages"
                  hint={
                    multiPages.length > 1
                      ? `Creates ${multiPages.length} drafts (${multiPages
                          .slice(0, 3)
                          .map(
                            (item) =>
                              `“${experimentNameForPage(previewBaseName, item.title, true)}”`,
                          )
                          .join(", ")}${
                          multiPages.length > 3
                            ? ` + ${multiPages.length - 3} more`
                            : ""
                        }), so each page keeps its own honest conversion metrics.`
                      : "Creates one draft experiment per selected page so each page keeps its own honest conversion metrics."
                  }
                >
                  <MultiCombobox
                    id="experiment-pages"
                    ariaLabel="Pages"
                    options={pageOptions}
                    values={selectedPageIds}
                    onValuesChange={setSelectedPageIds}
                    placeholder="Choose pages to test…"
                    searchPlaceholder="Search pages by title or /slug…"
                    emptyText="No matching pages."
                  />
                </Field>
              )}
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
                  {targetPages.length > 1
                    ? "Each page gets its own draft and is measured separately. Enter a typical conversion rate to estimate how long each test takes."
                    : ctaGoal || !measuredPage
                      ? "Enter the rate the page converts at today."
                      : !measured
                        ? baseline.isFetching
                          ? "Measuring this page…"
                          : "Enter the rate the page converts at today."
                        : usable
                          ? `Measured over the last ${measured.days} days: ${percent(measured.rate)} of ${count(measured.visitors)} visitors, about ${count(Math.round(measured.visitorsPerDay))} a day. Change it if you know better.`
                          : `Only ${count(measured.visitors)} ${measured.visitors === 1 ? "visitor" : "visitors"} seen on ${shown.path(measuredPage.slug)} in ${measured.days} days, too few to measure (${analyticsLimits.baselineMinVisitors} needed), so this starts at 3%.`}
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
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="secondary" asChild>
                  <Link to="/admin/experiments">Cancel</Link>
                </Button>
                {canEditVariantDirectly ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={create.isPending || testable.length === 0}
                      onClick={() => submit("draft")}
                    >
                      Create draft
                    </Button>
                    <Button
                      type="submit"
                      disabled={create.isPending || testable.length === 0}
                    >
                      <Pencil />
                      Create &amp; edit variant
                    </Button>
                  </>
                ) : (
                  <Button
                    type="submit"
                    disabled={create.isPending || targetPages.length === 0}
                  >
                    {progress
                      ? `Creating ${progress.done} of ${progress.total}…`
                      : targetPages.length > 1
                        ? `Create ${targetPages.length} drafts`
                        : "Create draft"}
                  </Button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </TooltipProvider>
  );
}
