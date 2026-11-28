import { useEditor } from "@craftjs/core";
import { type Page, pageSchema } from "@repo/contracts";
import { cn } from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { post } from "../../lib/api";
import { pageOptions, pagesKey } from "../admin/queries";

export type SaveState = "saved" | "pending" | "saving" | "error";
export type Changes = (serialize: () => string) => void;

export function isTyping(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (element.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName))
  );
}

/** Writes a serialized tree somewhere other than the page's draft. */
export type Persist = (content: Record<string, unknown>) => Promise<void>;

/**
 * Saves the draft a moment after each change, one request at a time. By
 * default the tree is the page's draft; `persist` sends it elsewhere (an
 * experiment's variant).
 */
export function useAutosave(
  page: Page,
  changes: RefObject<Changes | null>,
  persist?: Persist,
) {
  const queryClient = useQueryClient();
  const { query } = useEditor();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const baseline = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef<Promise<void> | null>(null);

  const save = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    const content = query.serialize();
    if (content === baseline.current) {
      setState("saved");
      return;
    }
    setState("saving");
    const tree = JSON.parse(content) as Record<string, unknown>;
    const request = (
      persist
        ? persist(tree)
        : post(
            `/api/admin/pages/${encodeURIComponent(page.id)}`,
            pageSchema,
            { content: tree },
            "PATCH",
          ).then((saved) => {
            queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
            void queryClient.invalidateQueries({
              queryKey: pagesKey,
              exact: true,
            });
          })
    )
      .then(() => {
        baseline.current = content;
        setError(null);
        setState(query.serialize() === content ? "saved" : "pending");
      })
      .catch((cause: Error) => {
        setError(cause.message);
        setState("error");
        throw cause;
      })
      .finally(() => {
        inflight.current = null;
      });
    inflight.current = request.catch(() => undefined);
    await request;
  }, [page.id, query, queryClient, persist]);

  useEffect(() => {
    changes.current = (serialize) => {
      const content = serialize();
      // Calls before the page has finished loading aren't edits; the first
      // complete tree is the baseline. (Craft normalises some fields, such as
      // display names, so the stored JSON can't be the baseline.)
      if (baseline.current === null) {
        const loaded = Object.keys(JSON.parse(content) as object).length;
        if (loaded >= Object.keys(page.content).length)
          baseline.current = content;
        return;
      }
      if (content === baseline.current) return;
      setState("pending");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save().catch(() => undefined), 800);
    };
    return () => {
      changes.current = null;
    };
  }, [changes, save, page.content]);

  useEffect(() => {
    if (state === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  return { state, error, save };
}

export function SaveStatus({
  state,
  error,
}: {
  state: SaveState;
  error: string | null;
}) {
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
