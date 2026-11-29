import {
  type Experiment,
  type ExperimentResults,
  experimentApplySchema,
  experimentLimits,
  type Page,
  pageSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  SeriesSwatch,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { post } from "../../lib/api";
import { pagesKey } from "../admin/queries";
import { experimentPath, percent } from "./queries";

export type Promoted = {
  variantName: string;
  pageId: string;
  pageSlug: string;
  published: boolean;
};

/** The variant to offer first: the chosen winner, the suggested one, or
 * whichever has the best chance. */
export function promoteDefault(
  experiment: Experiment,
  results: ExperimentResults | undefined,
) {
  if (experiment.winnerVariantId) return experiment.winnerVariantId;
  if (results?.suggestedWinnerId) return results.suggestedWinnerId;
  const leader = results
    ? [...results.variants].sort((a, b) => b.best - a.best)[0]
    : undefined;
  return leader?.variantId ?? experiment.variants[0]?.id ?? null;
}

/**
 * Promote one variant of a completed test into the page: write it into the
 * draft, and publish straight away when nothing else is waiting in the
 * draft. A weak result is named before it ships.
 */
export function PromoteDialog({
  experiment,
  results,
  page,
  open,
  onOpenChange,
  onPromoted,
}: {
  experiment: Experiment;
  results: ExperimentResults | undefined;
  page: Page | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPromoted: (promoted: Promoted) => void;
}) {
  const queryClient = useQueryClient();
  const initial = promoteDefault(experiment, results);
  const [selected, setSelected] = useState<string | null>(initial);
  useEffect(() => {
    if (open) setSelected(initial);
  }, [open, initial]);
  const promote = useMutation({
    mutationFn: async ({
      variantId,
      publish,
    }: {
      variantId: string;
      publish: boolean;
    }) => {
      const applied = await post(
        `${experimentPath(experiment.id)}/apply`,
        experimentApplySchema,
        { variantId },
      );
      if (publish)
        await post(
          `/api/admin/pages/${encodeURIComponent(applied.pageId)}/publish`,
          pageSchema,
        );
      return { ...applied, published: publish };
    },
    onSuccess: (applied, { variantId }) => {
      void queryClient.invalidateQueries({ queryKey: pagesKey });
      onPromoted({
        variantName:
          experiment.variants.find((v) => v.id === variantId)?.name ??
          "The variant",
        pageId: applied.pageId,
        pageSlug: applied.pageSlug,
        published: applied.published,
      });
      onOpenChange(false);
    },
  });
  const control = experiment.variants[0];
  const choice = experiment.variants.find((v) => v.id === selected);
  const result = results?.variants.find((v) => v.variantId === selected);
  const isControl = !!choice && choice.id === control?.id;
  // A page test's control is the page itself: nothing to write.
  const nothingToDo = isControl && experiment.kind === "page";
  const weak =
    !!result &&
    !isControl &&
    result.visitors > 0 &&
    result.best < experimentLimits.winnerChance;
  const otherChanges = !!page?.hasUnpublishedChanges;
  const go = (publish: boolean) =>
    selected && promote.mutate({ variantId: selected, publish });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) promote.reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-[440px]">
        <div className="grid gap-1">
          <DialogTitle>Promote a variant</DialogTitle>
          <DialogDescription>
            Make one version the page itself, so every visitor sees it.
          </DialogDescription>
        </div>
        <div role="radiogroup" aria-label="Variant" className="grid gap-1">
          {experiment.variants.map((variant, index) => {
            const row = results?.variants.find(
              (v) => v.variantId === variant.id,
            );
            return (
              <label
                key={variant.id}
                className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-(--fr-input)"
              >
                <input
                  type="radio"
                  name="promote"
                  checked={selected === variant.id}
                  onChange={() => setSelected(variant.id)}
                />
                <SeriesSwatch index={index} />
                <span className="truncate">{variant.name}</span>
                {index === 0 && variant.name !== "Control" && (
                  <Badge variant="label">Control</Badge>
                )}
                {variant.id === experiment.winnerVariantId && (
                  <Badge variant="component">Chosen</Badge>
                )}
                {variant.id === results?.suggestedWinnerId && (
                  <Badge variant="tint">Winner</Badge>
                )}
                {row && row.visitors > 0 && (
                  <span className="ml-auto shrink-0 text-(--fr-text-muted) tabular-nums">
                    {percent(row.rate)} · {percent(row.best, 0)} best
                  </span>
                )}
              </label>
            );
          })}
        </div>
        {nothingToDo ? (
          <p className="text-(--fr-text-muted)">
            The page already is the control, so there's nothing to change.
            Visitors see it now that the test is over.
          </p>
        ) : (
          <>
            {weak && result && choice && (
              <p
                role="note"
                className="rounded-md bg-(--fr-warning-dimmed) p-2.5"
              >
                {choice.name} has a {percent(result.best, 0)} chance to be the
                best, below the {percent(experimentLimits.winnerChance, 0)} we
                suggest a winner at. It may do no better than{" "}
                {control?.name ?? "the control"}.
              </p>
            )}
            {otherChanges && (
              <p className="text-(--fr-text-muted)">
                The page has other unpublished changes, so it goes into the
                draft for you to review and publish with them.
              </p>
            )}
          </>
        )}
        {promote.isError && (
          <p role="alert" className="text-destructive">
            {promote.error.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {!nothingToDo && (
            <>
              <Button
                variant={otherChanges ? "primary" : "secondary"}
                disabled={!selected || promote.isPending}
                onClick={() => go(false)}
              >
                Put in the draft
              </Button>
              {!otherChanges && (
                <Button
                  disabled={!selected || promote.isPending}
                  onClick={() => go(true)}
                >
                  Promote and publish
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
