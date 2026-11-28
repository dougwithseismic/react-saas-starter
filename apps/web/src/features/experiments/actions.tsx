import {
  type Experiment,
  type ExperimentAction,
  experimentApplySchema,
  experimentRebaseResponseSchema,
  experimentSchema,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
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
import { post, remove } from "../../lib/api";
import { pagesKey } from "../admin/queries";
import { experimentOptions, experimentPath, experimentsKey } from "./queries";

/** Page variants that are still a copy of the page visitors see. */
export const unchangedVariants = (experiment: Experiment) =>
  experiment.kind === "page"
    ? experiment.variants.filter((variant) => variant.changed === false)
    : [];

/** Draft page variants copied from a page that has changed since. */
export const staleVariants = (experiment: Experiment) =>
  experiment.kind === "page"
    ? experiment.variants.filter((variant) => variant.stale)
    : [];

/** Whether starting should ask first: a variant has nothing to test, or
 * shows an old copy of the page. */
export const startNeedsCheck = (experiment: Experiment) =>
  unchangedVariants(experiment).length > 0 ||
  staleVariants(experiment).length > 0;

const listFormat = new Intl.ListFormat("en-GB", { type: "conjunction" });

/**
 * Start, pause, resume, complete, apply, duplicate and delete, for the list
 * and the detail page. Each takes the experiment id, so one set serves every
 * row.
 */
export function useExperimentMutations({
  onDuplicated,
  onDeleted,
}: {
  onDuplicated?: (copy: Experiment) => void;
  onDeleted?: (id: string) => void;
} = {}) {
  const queryClient = useQueryClient();
  const saved = (experiment: Experiment) => {
    queryClient.setQueryData(
      experimentOptions(experiment.id).queryKey,
      experiment,
    );
    void queryClient.invalidateQueries({ queryKey: experimentsKey });
  };
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ExperimentAction }) =>
      post(`${experimentPath(id)}/action`, experimentSchema, action),
    onSuccess: saved,
  });
  const apply = useMutation({
    mutationFn: (id: string) =>
      post(`${experimentPath(id)}/apply`, experimentApplySchema),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pagesKey }),
  });
  const duplicate = useMutation({
    mutationFn: (id: string) =>
      post(`${experimentPath(id)}/duplicate`, experimentSchema),
    onSuccess: (copy) => {
      saved(copy);
      onDuplicated?.(copy);
    },
  });
  const destroy = useMutation({
    mutationFn: (id: string) => remove(experimentPath(id)),
    onSuccess: (_, id) => {
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
      onDeleted?.(id);
    },
  });
  // The most recent one to fail; a later success clears its own message.
  const failed = [act, apply, duplicate, destroy]
    .filter((mutation) => mutation.isError)
    .sort((a, b) => b.submittedAt - a.submittedAt)[0];
  return { act, apply, duplicate, destroy, error: failed?.error?.message };
}

/**
 * Moves a draft page variant onto the page as it is now, keeping its edits
 * or starting over. Reports how many edits clashed with the page's.
 */
export function useRebase(experimentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      variantId,
      keepChanges,
    }: {
      variantId: string;
      keepChanges: boolean;
    }) =>
      post(
        `${experimentPath(experimentId)}/variants/${encodeURIComponent(variantId)}/rebase`,
        experimentRebaseResponseSchema,
        { keepChanges },
      ),
    onSuccess: ({ experiment }) => {
      queryClient.setQueryData(
        experimentOptions(experiment.id).queryKey,
        experiment,
      );
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
    },
  });
}

export function StartOverDialog({
  name,
  open,
  onOpenChange,
  onConfirm,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>Start {name} over from the page?</AlertDialogTitle>
        <AlertDialogDescription>
          {name} becomes a fresh copy of the page as visitors see it now. Its
          edits are discarded and can't be brought back.
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Discard edits and start over
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const names = (list: { name: string }[]) =>
  listFormat.format(list.map((variant) => variant.name));

/**
 * Asks before starting a page test whose variants are still the page, or
 * were copied from an older version of it.
 */
export function StartAnywayDialog({
  experiment,
  open,
  onOpenChange,
  onStart,
}: {
  experiment: Experiment | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: () => void;
}) {
  const unchanged = experiment ? unchangedVariants(experiment) : [];
  const stale = experiment
    ? staleVariants(experiment).filter((variant) => variant.changed !== false)
    : [];
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>
          {unchanged.length > 0
            ? `${names(unchanged)} ${unchanged.length === 1 ? "is" : "are"} the same as the control`
            : `${names(stale)} ${stale.length === 1 ? "shows" : "show"} an old copy of the page`}
        </AlertDialogTitle>
        <AlertDialogDescription className="grid gap-2">
          {unchanged.length > 0 && (
            <span>
              Visitors would see the same page whichever variant they get, so
              the test can't find a difference. Edit{" "}
              {unchanged.length === 1 ? "the variant" : "each variant"} in the
              editor first, or start anyway to check the traffic split.
            </span>
          )}
          {stale.length > 0 && (
            <span>
              The page has changed since {names(stale)}{" "}
              {stale.length === 1 ? "was" : "were"} copied, so the test would
              measure those page changes as well as your edits. Update{" "}
              {stale.length === 1 ? "it" : "them"} to the current page first.
            </span>
          )}
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="primary" onClick={onStart}>
            Start anyway
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DeleteExperimentDialog({
  name,
  open,
  onOpenChange,
  onDelete,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete "{name}"?</AlertDialogTitle>
        <AlertDialogDescription>
          The experiment and its results are removed. The page stays as it is.
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onDelete}>
            Delete experiment
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CompleteDialog({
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
