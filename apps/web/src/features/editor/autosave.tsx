import { useEditor } from "@craftjs/core";
import {
  applyContentChanges,
  type ContentTree,
  contentChanges,
  contentEditorMessage,
  isOverlaySlug,
  type Page,
  type PageUpdate,
  pageSchema,
} from "@repo/contracts";
import { Button, cn } from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { overlaysOptions, pageOptions, pagesKey } from "../admin/queries";

// "conflict": the draft was saved elsewhere since this tab loaded it, so
// autosave has stopped until the person reloads.
export type SaveState = "saved" | "pending" | "saving" | "error" | "conflict";
export type Changes = (serialize: () => string) => void;

export function isTyping(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (element.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName))
  );
}

/**
 * In a dialog, menu or list box: its keys aren't the canvas's shortcuts. A
 * workspace (a whole editor in a sheet, like a form's fields over the page
 * editor) keeps its own.
 */
export function inOverlay(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest(
      "[role=dialog]:not([data-workspace]), [role=menu], [role=listbox]",
    )
  );
}

/**
 * A workspace is open over the editor (a form's fields in a sheet): none of
 * the editor's own shortcuts, wherever focus is.
 */
export function workspaceOpen() {
  return document.querySelector("[data-workspace]") !== null;
}

// The draft's updatedAt each page was last loaded or saved at in this tab.
// Autosave sends it, so a stale tab can't overwrite a draft that changed
// elsewhere (an agent's split test); the server answers CONFLICT instead.
const draftBase = new Map<string, string>();

/** Records a draft this tab now holds: after saving it or loading it again. */
export function noteDraft(page: Pick<Page, "id" | "updatedAt">) {
  draftBase.set(page.id, page.updatedAt);
}

/** The draft's updatedAt this tab holds, if it has loaded the page. */
export const draftHeld = (pageId: string) => draftBase.get(pageId);

// This tab's writes to a page's draft, one at a time, so each is sent with
// the draft the one before it left: the canvas's autosave and a details
// save never refuse each other.
const turns = new Map<string, Promise<unknown>>();
// The autosaves to stop when a write to their page's draft is refused.
const refusals = new Map<string, Set<() => void>>();

function inTurn<T>(pageId: string, work: () => Promise<T>): Promise<T> {
  const next = (turns.get(pageId) ?? Promise.resolve())
    .catch(() => undefined)
    .then(work);
  const settled = next.catch(() => undefined);
  turns.set(pageId, settled);
  void settled.then(() => {
    if (turns.get(pageId) === settled) turns.delete(pageId);
  });
  return next;
}

/**
 * Saves part of a page's draft (its content, details or settings) over the
 * draft this tab holds. One saved elsewhere since is refused with CONFLICT,
 * and the page's autosave stops and offers a reload, as when its own save
 * is refused. Otherwise the server checked it, so the saved draft is this
 * tab's from now on.
 */
export function saveDraft(
  pageId: string,
  // The canvas's tree as serialized; the server checks it as content.
  change: Omit<PageUpdate, "baseUpdatedAt" | "content"> & {
    content?: Record<string, unknown>;
  },
) {
  return inTurn(pageId, async () => {
    try {
      const saved = await post(
        `/api/admin/pages/${encodeURIComponent(pageId)}`,
        pageSchema,
        { ...change, baseUpdatedAt: draftBase.get(pageId) },
        "PATCH",
      );
      noteDraft(saved);
      return saved;
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "CONFLICT")
        for (const refused of refusals.get(pageId) ?? []) refused();
      throw cause;
    }
  });
}

// Page settings saved as a field loses focus. Clicking Publish blurs the
// field first, so publishing waits for these before it reads the draft.
const settingsSaves = new Set<Promise<unknown>>();

/** Runs a page settings save that publishing waits for. */
export function trackSettingsSave<T>(work: Promise<T>) {
  settingsSaves.add(work);
  work.then(
    () => settingsSaves.delete(work),
    () => settingsSaves.delete(work),
  );
  return work;
}

/** Resolves once every page settings save in flight has finished. */
export const settingsSaved = () => Promise.allSettled([...settingsSaves]);

/** Writes a serialized tree somewhere other than the page's draft. */
export type Persist = (content: Record<string, unknown>) => Promise<void>;

/**
 * Saves the draft a moment after each change, one request at a time. By
 * default the tree is the page's draft; `persist` sends it elsewhere (an
 * experiment's variant). `contentOnly` is a content editor's (PRD 83, part
 * B): only the words and pictures changed since the last save are sent,
 * made on the draft as the server last gave it, so nothing the canvas tidies
 * as it loads goes with them; a change that isn't theirs isn't sent at all.
 */
export function useAutosave(
  page: Page,
  changes: RefObject<Changes | null>,
  persist?: Persist,
  { contentOnly = false }: { contentOnly?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const { actions, query } = useEditor();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const baseline = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef<Promise<void> | null>(null);
  const conflict = useRef(false);
  // The draft the canvas was loaded from.
  const loadedAt = useRef(page.updatedAt);
  useEffect(() => {
    noteDraft({ id: page.id, updatedAt: loadedAt.current });
  }, [page.id]);
  // A details or settings save refused because the draft changed
  // elsewhere stops autosave too, with the same offer to reload.
  useEffect(() => {
    if (persist) return;
    const refused = () => {
      clearTimeout(timer.current);
      conflict.current = true;
      setError(null);
      setState("conflict");
    };
    const listening = refusals.get(page.id) ?? new Set();
    listening.add(refused);
    refusals.set(page.id, listening);
    return () => {
      listening.delete(refused);
      if (listening.size === 0) refusals.delete(page.id);
    };
  }, [page.id, persist]);

  const save = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    // Nothing more is saved over a draft that changed elsewhere; the edits
    // stay on the canvas until the person reloads.
    if (conflict.current)
      throw new Error("This page changed elsewhere. Reload to see it.");
    const content = query.serialize();
    if (content === baseline.current) {
      setState("saved");
      return;
    }
    let tree = JSON.parse(content) as Record<string, unknown>;
    if (contentOnly && !persist) {
      // A content editor's changes since the last save, on the stored draft.
      const found = contentChanges(
        JSON.parse(baseline.current ?? content) as ContentTree,
        tree as ContentTree,
      );
      const stored =
        queryClient.getQueryData(pageOptions(page.id).queryKey)?.content ??
        page.content;
      const made = applyContentChanges(stored as ContentTree, found.changes);
      const refused =
        found.issue?.message ?? (made.missed > 0 ? contentEditorMessage : null);
      if (refused) {
        setError(refused);
        setState("error");
        throw new Error(refused);
      }
      tree = made.tree;
    }
    setState("saving");
    const request = (
      persist
        ? persist(tree)
        : saveDraft(page.id, { content: tree }).then((saved) => {
            queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
            void queryClient.invalidateQueries({
              queryKey: pagesKey,
              exact: true,
            });
            if (isOverlaySlug(saved.slug))
              void queryClient.invalidateQueries({
                queryKey: overlaysOptions.queryKey,
              });
          })
    )
      .then(() => {
        baseline.current = content;
        setError(null);
        setState(query.serialize() === content ? "saved" : "pending");
      })
      .catch((cause: Error) => {
        if (cause instanceof ApiError && cause.code === "CONFLICT") {
          conflict.current = true;
          setError(null);
          setState("conflict");
        } else {
          setError(cause.message);
          setState("error");
        }
        throw cause;
      })
      .finally(() => {
        inflight.current = null;
      });
    inflight.current = request.catch(() => undefined);
    await request;
  }, [page.id, page.content, query, queryClient, persist, contentOnly]);

  useEffect(() => {
    // Calls before the page has finished loading aren't edits; the first
    // complete tree is the baseline. (Craft normalises some fields, such as
    // display names, so the stored JSON can't be the baseline.)
    const complete = (content: string) =>
      Object.keys(JSON.parse(content) as object).length >=
      Object.keys(page.content).length;
    // The canvas loads before this listens (its effects run first), so a
    // tree already there is the baseline: otherwise the first edit, made
    // before anything is selected (an overlay's settings), would be taken
    // for the load and never saved.
    if (baseline.current === null) {
      const loaded = query.serialize();
      if (complete(loaded)) baseline.current = loaded;
    }
    changes.current = (serialize) => {
      const content = serialize();
      if (baseline.current === null) {
        if (complete(content)) baseline.current = content;
        return;
      }
      if (content === baseline.current) return;
      if (conflict.current) return;
      setState("pending");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save().catch(() => undefined), 800);
    };
    return () => {
      changes.current = null;
    };
  }, [changes, save, page.content, query]);

  useEffect(() => {
    if (state === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  /**
   * Puts a draft saved elsewhere on the canvas and saves on top of it from
   * now on: an accepted agent edit (PRD 58), the draft after a reload, or a
   * restored version (PRD 81). `content` is what the canvas loads, when it
   * differs from the draft as saved (upgraded to today's blocks).
   */
  const adopt = useCallback(
    (latest: Page, content = latest.content) => {
      clearTimeout(timer.current);
      noteDraft(latest);
      // Saved elsewhere (a component's main) isn't the page's draft.
      if (!persist)
        queryClient.setQueryData(pageOptions(page.id).queryKey, latest);
      conflict.current = false;
      actions.deserialize(JSON.stringify(content));
      // Undo starts here: it can't step back into the canvas as it was,
      // which would undo someone else's saved work (the soft lock's
      // reloads, PRD 83) or a restore.
      actions.history.clear();
      baseline.current = query.serialize();
      setError(null);
      setState("saved");
    },
    [actions, page.id, query, queryClient, persist],
  );

  /** Drops this tab's edits for the draft as it is now on the server. */
  const reload = useCallback(async () => {
    clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    adopt(
      await queryClient.fetchQuery({ ...pageOptions(page.id), staleTime: 0 }),
    );
  }, [adopt, page.id, queryClient]);

  return { state, error, save, reload, adopt };
}

export function SaveStatus({
  state,
  error,
  reload,
  conflict,
}: {
  state: SaveState;
  error: string | null;
  /** Offered when the draft changed elsewhere. */
  reload?: () => Promise<void>;
  /** What to say then, for what isn't a page (a component's main). */
  conflict?: string;
}) {
  if (state === "conflict")
    return (
      <ChangedElsewhere
        reload={reload}
        className="px-1.25"
        {...(conflict ? { message: conflict } : {})}
      />
    );
  const text = {
    saved: "Saved",
    pending: "Unsaved changes",
    saving: "Saving…",
    error: error ?? "Not saved",
  }[state];
  return (
    <span
      role="status"
      className={cn(
        "truncate px-1.25 text-(--fr-text-muted) max-lg:sr-only",
        state === "error" && "text-destructive",
      )}
    >
      {text}
    </span>
  );
}

/**
 * The draft was saved elsewhere since this tab loaded it: autosave has
 * stopped, and the person's edits stay until they reload. An agent's page
 * edit (PRD 58) says the same when the page moved since the agent read it,
 * with its own message, wrapped in the review card.
 */
export function ChangedElsewhere({
  reload,
  className,
  message = "This page changed elsewhere (an agent may have added a test).",
  wrap = false,
}: {
  reload?: () => Promise<void>;
  className?: string;
  message?: string;
  /** Wraps the message at every width instead of one truncated line. */
  wrap?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-2",
        wrap && "items-start",
        className,
      )}
    >
      {/* Phones have room for the button only, as with the save status. */}
      <span
        role="status"
        className={cn(
          "text-(--fr-text-muted)",
          wrap ? "leading-[1.5]" : "truncate max-lg:sr-only",
        )}
      >
        {message}
      </span>
      {reload && (
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void reload().finally(() => setBusy(false));
          }}
        >
          Reload
        </Button>
      )}
    </span>
  );
}
