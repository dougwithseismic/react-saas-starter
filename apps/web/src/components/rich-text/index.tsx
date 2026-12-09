/*
 * The rich text editor for Markdown fields (PRD 97), loaded on demand: this
 * module holds only its types and a same-height placeholder, so a screen
 * that imports it doesn't pull TipTap in until the field shows. The editor
 * itself (`./editor`) knows nothing of the media library or the site's
 * pages: each screen passes those in as `providers`.
 */
import type { EmailCard, MarkdownOutline } from "@repo/contracts";
import { Button, Skeleton } from "@repo/ui";
import { AlertTriangle } from "lucide-react";
import {
  Component,
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
} from "react";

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

/** A library video, as a `::video` line names it (PRD 97 part B). */
export type RichTextVideo = { id: string; title: string; clip: boolean };

export type VideoPickerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (video: RichTextVideo) => void;
};

/** A post or product an email's card shows (PRD 145 part B). */
export type RichTextCard = EmailCard;

export type CardPickerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (card: RichTextCard) => void;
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
  /** The media library's videos, to choose one from (fields with `video`). */
  VideoPicker?: ComponentType<VideoPickerProps>;
  /** A library video as the page plays it, for the editor's preview. */
  VideoPreview?: ComponentType<RichTextVideo>;
  /** The newsletter's posts and the store's products (fields with `emailBlocks`). */
  CardPicker?: ComponentType<CardPickerProps>;
};

/**
 * Where the editor sits: a panel or screen field with its toolbar
 * ("field"), a short field with a small toolbar and no headings, tables,
 * images or code blocks ("compact"), a comment's: the short field's tools
 * plus code, its limit counted on the Markdown ("comment"), or the page
 * itself, styled exactly as published, with no frame and a dock under it
 * ("canvas").
 */
export type RichTextVariant = "field" | "compact" | "comment" | "canvas";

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
  variant?: RichTextVariant;
  /** Library videos on a line of their own (`::video`): answers and articles. */
  video?: boolean;
  /**
   * Email blocks (PRD 145 part B): buttons, post and product cards and two
   * columns, for newsletter posts and automation emails.
   */
  emailBlocks?: boolean;
  /**
   * Writing checks in the footer: a skipped heading level, an image without
   * alt text, a link to a page that isn't published, a very long paragraph,
   * and the reading time.
   */
  checks?: boolean;
  /** On the canvas: put the cursor at this point on screen when it opens. */
  focusAt?: { x: number; y: number };
  /** On the canvas: Escape or Done, after the text is passed on. */
  onDone?: () => void;
  /**
   * Set to a function that puts words in where the cursor is (a form's
   * merge tags), while the editor is open.
   */
  insertRef?: { current: ((text: string) => void) | null };
};

type EditorModule = typeof import("./editor");

/** The editor's chunk didn't arrive, after the retries. */
class EditorLoadError extends Error {}

/** Waits after each failed try before the next: two more, close together. */
const retryWaits = [300, 1200];
let loading: Promise<EditorModule> | null = null;
let failed = false;
let tries = 0;

/**
 * The address a failed import names. A browser keeps a module that failed to
 * load and fails it again without asking, so a retry asks for the address
 * afresh, with a query of its own.
 */
function freshImport(error: unknown): Promise<EditorModule> {
  const url = /https?:\/\/[^\s'"]+/.exec(String(error))?.[0];
  if (!url) return import("./editor");
  tries++;
  return import(
    /* @vite-ignore */ `${url}${url.includes("?") ? "&" : "?"}retry=${tries}`
  );
}

/**
 * Loads the editor's chunk once for every field, trying again twice after a
 * short wait (a dropped connection, a deploy mid-session). If it still fails,
 * the next call starts again.
 */
export function loadEditor(): Promise<EditorModule> {
  loading ??= (async () => {
    // The first failure names the chunk's own address.
    let first: unknown = null;
    for (let attempt = 0; ; attempt++) {
      try {
        return await (first === null ? import("./editor") : freshImport(first));
      } catch (error) {
        first ??= error;
        const wait = retryWaits[attempt];
        if (wait === undefined) throw new EditorLoadError(String(error));
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  })().catch((error: unknown) => {
    loading = null;
    failed = true;
    throw error;
  });
  return loading;
}

let Editor = lazy(loadEditor);

/**
 * The editor once it's loaded, or in its place when it can't load, with
 * Retry. The value is untouched: nothing was shown, so nothing was edited.
 */
class LoadedEditor extends Component<
  { field: RichTextProps },
  { error: unknown }
> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  retry = () => {
    // A lazy component that failed stays failed: make a fresh one.
    if (failed) {
      failed = false;
      Editor = lazy(loadEditor);
    }
    this.setState({ error: null });
  };
  render() {
    const { field } = this.props;
    const { error } = this.state;
    if (error === null)
      return (
        <Suspense fallback={<Placeholder minHeight={field.minHeight} />}>
          <Editor {...field} />
        </Suspense>
      );
    // Anything else is a bug, for the screen's own error boundary.
    if (!(error instanceof EditorLoadError)) throw error;
    return <LoadFailed minHeight={field.minHeight} retry={this.retry} />;
  }
}

function LoadFailed({
  minHeight = 240,
  retry,
}: {
  minHeight?: number;
  retry: () => void;
}) {
  return (
    <div
      className="rich-text grid place-content-center justify-items-center gap-2 rounded-lg bg-input p-4 text-center"
      style={{ minHeight: minHeight + 40 }}
      role="alert"
    >
      <AlertTriangle aria-hidden className="size-4 text-(--fr-text-muted)" />
      <p className="font-[550] text-foreground">Couldn't load the editor</p>
      <p className="max-w-80 text-(--fr-text-muted)">
        Nothing in this field has changed. Check your connection and try again,
        or reload the page if the site was just updated.
      </p>
      <Button variant="secondary" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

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
  return <LoadedEditor field={props} />;
}
