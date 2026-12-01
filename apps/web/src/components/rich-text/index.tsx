/*
 * The rich text editor for Markdown fields (PRD 97), loaded on demand: this
 * module holds only its types and a same-height placeholder, so a screen
 * that imports it doesn't pull TipTap in until the field shows. The editor
 * itself (`./editor`) knows nothing of the media library or the site's
 * pages: each screen passes those in as `providers`.
 */
import type { MarkdownOutline } from "@repo/contracts";
import { Skeleton } from "@repo/ui";
import { type ComponentType, lazy, type ReactNode, Suspense } from "react";

/** Somewhere a link can go, as the link box offers it. */
export type LinkSuggestion = {
  href: string;
  title: string;
  /** What it is, as a word: Page, Answer, Product… */
  kind: string;
  /** A line under the title. */
  detail?: string;
};

export type RichTextImage = { src: string; alt: string };

export type ImagePickerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (image: RichTextImage) => void;
};

export type RichTextProviders = {
  /** Places on the site matching what was typed in the link box. */
  searchLinks?: (
    query: string,
    signal: AbortSignal,
  ) => Promise<LinkSuggestion[]>;
  /** What's wrong with a link's address ("That page isn't published"), or null. */
  checkLink?: (href: string, signal: AbortSignal) => Promise<string | null>;
  /** The media library, to choose an image from. */
  ImagePicker?: ComponentType<ImagePickerProps>;
  /** Uploads a pasted or dropped image to the media library. */
  uploadImage?: (
    file: File,
    options: { onProgress: (fraction: number) => void; signal: AbortSignal },
  ) => Promise<RichTextImage>;
};

export type RichTextProps = {
  /** The id of the editable area, for a label or for focusing it. */
  id?: string;
  /** Markdown. */
  value: string;
  /** Called with Markdown after an edit, never on opening. */
  onChange: (markdown: string) => void;
  /** Which kind of field this is, for remembering Markdown mode: "answer-body". */
  kind: string;
  /** Which heading levels it offers. */
  outline?: MarkdownOutline;
  /** The most Markdown it holds, counted as the server counts it. */
  limit: number;
  readOnly?: boolean;
  placeholder?: string;
  /** The field's name for screen readers, when no label points at `id`. */
  label?: string;
  /** The text's language, for spellcheck: a translation's. */
  lang?: string;
  /**
   * How long after a pause an edit is passed on, in ms. Edits also pass on
   * when the field loses focus, on ⌘S and when it closes.
   */
  commitDelay?: number;
  /** The writing area's least height, in px. */
  minHeight?: number;
  /** Shown at the start of the footer: an outline, a word count. */
  hint?: ReactNode;
  /** Under the footer: a check on the content, like a translation's links. */
  note?: ReactNode;
  providers?: RichTextProviders;
  className?: string;
};

const Editor = lazy(() => import("./editor"));

/** Starts loading the editor, say when a screen that has one opens. */
export const preloadRichText = () => import("./editor");

/** The toolbar's height plus the writing area's, so nothing jumps on load. */
function Placeholder({ minHeight = 240 }: { minHeight?: number }) {
  return (
    <div
      className="rich-text grid overflow-hidden rounded-lg bg-input"
      aria-busy="true"
    >
      <span className="sr-only">Loading the editor</span>
      <div className="h-10 border-(--fr-panel-divider) border-b" />
      <Skeleton className="m-3 h-4 w-2/3" />
      <div style={{ minHeight: minHeight - 40 }} />
    </div>
  );
}

/** A Markdown field written as it will look (see `RichTextProps`). */
export function RichTextEditor(props: RichTextProps) {
  return (
    <Suspense fallback={<Placeholder minHeight={props.minHeight} />}>
      <Editor {...props} />
    </Suspense>
  );
}
