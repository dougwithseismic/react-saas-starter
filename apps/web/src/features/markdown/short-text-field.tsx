/*
 * A short field with formatting (PRD 97 part B): the rich text editor's
 * compact form, with bold, italic, links and the two lists. A value that's
 * still plain text opens as the same words and stays plain until it's
 * edited; the first edit saves Markdown with its format, "markdown".
 */
import {
  inlineMarkdownFormat,
  isMarkdownFormat,
  plainTextMarkdown,
  type TextFormat,
} from "@repo/contracts";
import { useMemo } from "react";
import { MarkdownEditor } from "./markdown-editor";

export function ShortTextField({
  id,
  kind,
  label,
  value,
  format,
  limit,
  placeholder,
  minHeight = 88,
  insertRef,
  onChange,
}: {
  id?: string;
  /** Which kind of field, for remembering Markdown mode: "author-bio". */
  kind: string;
  /** Its name for screen readers. */
  label: string;
  value: string;
  format?: string | null;
  limit: number;
  placeholder?: string;
  minHeight?: number;
  /** Set to a function that puts words in at the cursor (merge tags). */
  insertRef?: { current: ((text: string) => void) | null };
  onChange: (value: string, format: TextFormat) => void;
}) {
  // The same text each render, so the editor sees no change from outside.
  const markdown = useMemo(
    () => (isMarkdownFormat(format) ? value : plainTextMarkdown(value)),
    [value, format],
  );
  return (
    <MarkdownEditor
      id={id}
      kind={kind}
      variant="compact"
      label={label}
      value={markdown}
      limit={limit}
      placeholder={placeholder ?? "Write, and select words to format them"}
      minHeight={minHeight}
      commitDelay={250}
      insertRef={insertRef}
      onChange={(next) => onChange(next, inlineMarkdownFormat)}
    />
  );
}
