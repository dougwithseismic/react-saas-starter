/*
 * A form draft's save state, on the form's page and in the fields sheet
 * over the page editor (PRD 88, part A): problems to fix first, someone
 * else's newer version, a failed save, saving, or saved.
 */
import { Button, Spinner } from "@repo/ui";
import { Check, CloudOff, TriangleAlert } from "lucide-react";
import type { useFormSave } from "./save";

export function SaveState({
  state,
  error,
  problems,
  onProblem,
  onReload = () => window.location.reload(),
}: {
  state: ReturnType<typeof useFormSave>["state"];
  error: string | null;
  problems: number;
  onProblem: () => void;
  /** Fetches the newer version to carry on from: the page, by default. */
  onReload?: () => void;
}) {
  if (problems)
    return (
      <button
        type="button"
        onClick={onProblem}
        className="flex items-center gap-1 text-(--fr-warning) hover:underline"
      >
        <TriangleAlert className="size-3.5" aria-hidden="true" />
        {problems === 1
          ? "Fix 1 problem to save"
          : `Fix ${problems} problems to save`}
      </button>
    );
  if (state === "conflict")
    return (
      <span className="flex items-center gap-1.5 text-destructive">
        <CloudOff className="size-3.5" aria-hidden="true" />
        {error}
        <Button size="sm" variant="secondary" onClick={onReload}>
          Reload
        </Button>
      </span>
    );
  if (state === "failed")
    return (
      <span className="flex items-center gap-1 text-destructive" role="alert">
        <CloudOff className="size-3.5" aria-hidden="true" />
        {error ?? "Not saved"} Retrying with your next change.
      </span>
    );
  if (state === "saving" || state === "waiting")
    return (
      <span className="flex items-center gap-1.5 text-(--fr-text-muted)">
        <Spinner className="size-3" />
        Saving…
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-(--fr-text-muted)">
      <Check className="size-3.5" aria-hidden="true" />
      Saved
    </span>
  );
}
