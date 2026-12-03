/*
 * What the full-window translation editors share (answers, PRD 60; glossary
 * terms, PRD 96 part B): the note on links and images the translation
 * dropped or added, and the preview's links that stay in the editor.
 */
import { markdownLinkCounts } from "@repo/contracts";
import { type MouseEvent, useMemo } from "react";
import { plural } from "../format";

/** Whether the translation kept the original's links and images. */
export function LinkCountNote({
  original,
  translation,
}: {
  original: string;
  translation: string;
}) {
  const before = useMemo(() => markdownLinkCounts(original), [original]);
  const after = useMemo(() => markdownLinkCounts(translation), [translation]);
  if (!translation.trim()) return null;
  const parts: string[] = [];
  if (before.links !== after.links)
    parts.push(
      `The original has ${plural(before.links, "link")}, this has ${after.links}.`,
    );
  if (before.images !== after.images)
    parts.push(
      `The original has ${plural(before.images, "image")}, this has ${after.images}.`,
    );
  if (!parts.length) return null;
  return <span data-testid="translation-link-note">{parts.join(" ")}</span>;
}

/** Links in the preview don't leave the editor; anchors still scroll. */
export function stayInEditor(event: MouseEvent) {
  const link = (event.target as Element).closest("a");
  if (link && !link.getAttribute("href")?.startsWith("#"))
    event.preventDefault();
}
