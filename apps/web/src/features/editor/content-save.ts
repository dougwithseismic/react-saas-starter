import {
  applyContentChanges,
  type ContentTree,
  contentChanges,
  contentEditorMessage,
} from "@repo/contracts";

/** Said after a refusal: what happens to the change, and to the rest. */
export const leftOutNote = "That change won't be saved; your others are.";
/** Said when the server refused a save the canvas thought was theirs. */
export const undoNote = "Undo your last change to keep saving.";

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** A refusal's reason with what the person can do about it. */
export const refusedWith = (reason: string, note: string) =>
  `${sentence(reason)} ${note}`;

export type ContentSave = {
  /** The stored draft with their changes made, or null when none are new. */
  content: ContentTree | null;
  /** What the next save compares the canvas with: this one, as sent. */
  baseline: ContentTree;
  /** Why a change on the canvas was left out, while it's there. */
  refused: string | null;
};

/**
 * A content editor's save (PRD 83, part B): the words and pictures changed
 * on the canvas since the last save, made on the draft as the server last
 * gave it, so nothing the canvas tidies as it loads goes with them. A change
 * that isn't theirs (a link's address, a layer added) is left out and the
 * rest are still saved; `refused` says why until it's undone. The baseline
 * moves on by what was sent only, so the change left out is found again.
 */
export function contentSave(
  baseline: ContentTree,
  canvas: ContentTree,
  stored: ContentTree,
): ContentSave {
  const found = contentChanges(baseline, canvas, { all: true });
  const made = applyContentChanges(stored, found.changes);
  const reason =
    found.issue?.message ?? (made.missed > 0 ? contentEditorMessage : null);
  const sent = made.made.length > 0;
  return {
    content: sent ? made.tree : null,
    baseline: sent ? applyContentChanges(baseline, made.made).tree : baseline,
    refused: reason ? refusedWith(reason, leftOutNote) : null,
  };
}
