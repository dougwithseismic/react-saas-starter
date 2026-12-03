import type { ReviewBoardState, ShipPublishResult } from "@repo/contracts";
import { toast } from "@repo/ui";
import { plural } from "../layout";

/** How a board's state shows, on the board and in Reviews (PRD 112). */
export const boardStateBadge: Record<
  ReviewBoardState,
  "outline" | "success" | "warning" | "destructive" | "tint"
> = {
  in_review: "outline",
  approved: "success",
  changes_requested: "warning",
  changed: "destructive",
  published: "tint",
};

/** What went wrong, as the API said it, or the fallback. */
export const message = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

/** A publish from Ship's toast: what went live, and the first that didn't. */
export function toastPublished(
  result: ShipPublishResult,
  id: string,
  action?: { label: string; onClick: () => void },
) {
  const done = result.board.published?.done.length ?? 0;
  const failed = result.board.published?.failed ?? [];
  const extra = action ? { action } : {};
  if (failed.length)
    toast.warning(
      `${plural(done, "change")} published; ${failed.length} didn't`,
      { id, description: failed[0]?.message, ...extra },
    );
  else toast.success(`${plural(done, "change")} published`, { id, ...extra });
}

/** The scheduled publishes a publish now takes the place of, or null. */
export function scheduledNote(
  changes: readonly { label: string; scheduledAt: string | null }[],
) {
  const scheduled = changes.filter((change) => change.scheduledAt);
  return scheduled.length
    ? `Publishing now takes the place of the scheduled publish of ${scheduled.map((change) => change.label).join(", ")}.`
    : null;
}
