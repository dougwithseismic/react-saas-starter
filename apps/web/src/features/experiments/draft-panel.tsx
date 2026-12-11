import {
  type Experiment,
  type ExperimentVariantInput,
  evenWeights,
  experimentLimits,
  type Page,
  variantKeys,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Checklist,
  type ChecklistItem,
  Feedback,
  Input,
  SeriesSwatch,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Columns2,
  ExternalLink,
  Pencil,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  StartOverDialog,
  staleVariants,
  unchangedVariants,
  useRebase,
} from "./actions";
import { changeCountCopy, VariantChanges } from "./changes";
import {
  experimentOptions,
  experimentsKey,
  saveVariants,
  scheduleTime,
  variantInputs,
} from "./queries";
import { useTestPath } from "./test-path";

/** A variant on its page; `path` is where the page shows (useTestPath). */
export const previewHref = (
  path: string,
  experiment: Experiment,
  key: string,
) => `${path}?experiment=${encodeURIComponent(experiment.id)}&variant=${key}`;

export function hasSplitTest(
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
export function DraftPanel({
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
