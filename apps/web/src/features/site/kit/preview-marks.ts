/*
 * Marks for a test preview on the live site (PRD 84). While an admin
 * previews a variant, each block whose root element a variant adds, changes
 * or moves carries `data-preview-change`, so the preview bar can outline it
 * and step through them. Visitors never have marks, so nothing is added to
 * their page.
 */
import { createContext } from "react";
import "./preview-marks.css";

/** How a variant differs at a block; "tested" marks the control's side. */
export type PreviewMark = "added" | "changed" | "moved" | "tested";
export type PreviewMarkMap = ReadonlyMap<string, PreviewMark>;

export const PreviewMarks = createContext<PreviewMarkMap | null>(null);

/** Tags (or untags) a block's root element with its mark. */
export function markBlock(
  element: HTMLElement,
  id: string,
  marks: PreviewMarkMap | null,
) {
  const mark = marks?.get(id);
  if (mark) element.dataset.previewChange = mark;
  else if (element.dataset.previewChange) delete element.dataset.previewChange;
}
