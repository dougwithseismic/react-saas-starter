import type { CommentAnchor, PageCommentThread } from "@repo/contracts";
import { toast } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sessionOptions } from "../../auth/queries";
import { isTyping } from "../autosave";
import type { ViewportId } from "../viewports";
import {
  commentPeopleOptions,
  commentsOptions,
  useCommentActions,
} from "./queries";

/** What a composer holds: its text, and the people picked to mention. */
export type ComposerText = {
  text: string;
  picked: { id: string; name: string }[];
};

/**
 * Comments in the page editor (PRD 83, part A): comment mode, the open
 * thread (in the URL as `?comment=`, once it's saved), a pin being written,
 * and the page's threads. Made once in the editor and handed to the pieces
 * that show it.
 */
export function useComments({
  pageId,
  enabled,
  viewportId,
  setViewportId,
}: {
  pageId: string;
  /** Only the page's own draft has comments: not a variant or translation. */
  enabled: boolean;
  viewportId: ViewportId;
  setViewportId: (id: ViewportId) => void;
}) {
  const navigate = useNavigate();
  const session = useQuery(sessionOptions);
  const user = session.data?.user;
  const me = useMemo(
    () =>
      user ? { id: user.id, name: user.name, image: user.image ?? null } : null,
    [user],
  );
  // Viewers read comments; only admins write them (the server checks too).
  const canWrite = user?.role === "admin";
  const list = useQuery({ ...commentsOptions(pageId), enabled });
  const people = useQuery({
    ...commentPeopleOptions,
    enabled: enabled && canWrite,
  });
  const actions = useCommentActions(pageId, me);
  // Not strict: the editor also edits an experiment's variant, on its own
  // route, where there are no comments.
  const urlId = useSearch({
    strict: false,
    select: (search): string | undefined => {
      const value = (search as { comment?: unknown }).comment;
      return enabled && typeof value === "string" ? value : undefined;
    },
  });
  // A new thread still saving is open here, not in the URL: a link to it
  // would lead nowhere.
  const [pendingId, setPendingState] = useState<string | null>(null);
  const pendingNow = useRef<string | null>(null);
  const setPendingId = useCallback((id: string | null) => {
    pendingNow.current = id;
    setPendingState(id);
  }, []);
  const openId = pendingId ?? urlId;
  const [mode, setModeState] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const [draft, setDraftState] = useState<CommentAnchor | null>(null);
  // The text a new comment starts with: what didn't save, put back.
  const [draftInitial, setDraftInitial] = useState<ComposerText | null>(null);
  // Whether the new comment has text, so a stray click keeps it.
  const draftDirty = useRef(false);
  const setDraft = useCallback(
    (anchor: CommentAnchor | null, initial: ComposerText | null = null) => {
      setDraftState(anchor);
      setDraftInitial(initial);
      draftDirty.current = !!initial?.text.trim();
    },
    [],
  );
  // A thread to scroll into view and select the block of, once the canvas
  // is at its breakpoint.
  const [reveal, setReveal] = useState<{ id: string; at: number } | null>(null);
  const threads = list.data?.threads ?? [];
  const open = threads.find((thread) => thread.id === openId) ?? null;
  // The thread open in the URL as of now, for callbacks that finish after
  // a request. (Set as navigation starts, and from the URL each time it
  // changes.)
  const openNow = useRef(urlId);
  const urlOpen = useRef(urlId);
  if (urlOpen.current !== urlId) {
    urlOpen.current = urlId;
    openNow.current = urlId;
  }

  const go = useCallback(
    (id: string | undefined, replace: boolean) =>
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId },
        search: (prev) => ({ ...prev, comment: id }),
        replace,
        viewTransition: false,
      }),
    [navigate, pageId],
  );
  /** Opens a thread; `show` moves the canvas to it as well. */
  const openThread = useCallback(
    (thread: PageCommentThread | null, show = false) => {
      setDraft(null);
      const current = openNow.current;
      if (!thread) {
        setPendingId(null);
        if (current) go(undefined, true);
        openNow.current = undefined;
        return;
      }
      if (thread.id.startsWith("pending-")) {
        setPendingId(thread.id);
        return;
      }
      setPendingId(null);
      if (show) {
        setViewportId(thread.anchor.breakpoint);
        setReveal({ id: thread.id, at: Date.now() });
      }
      // Back closes a thread opened from none; moving between threads
      // replaces it.
      if (thread.id !== current) go(thread.id, !!current);
      openNow.current = thread.id;
    },
    [go, setViewportId, setDraft, setPendingId],
  );
  /** A new thread saved: it opens in place of its pin, if that's still open. */
  const saved = useCallback(
    (tempId: string, thread: PageCommentThread) => {
      if (pendingNow.current === tempId) openThread(thread);
    },
    [openThread],
  );
  const setMode = useCallback(
    (on: boolean) => {
      setModeState(on);
      if (!on) openThread(null);
    },
    [openThread],
  );

  // A link to a thread (the mention email's) opens it at its pin, in
  // comment mode. One that's gone says so and is dropped from the URL.
  const arrived = useRef(false);
  useEffect(() => {
    if (!enabled || arrived.current || !list.data) return;
    arrived.current = true;
    if (!urlId) return;
    const found = list.data.threads.find((thread) => thread.id === urlId);
    if (!found) {
      toast.info("That comment was deleted.");
      go(undefined, true);
      return;
    }
    setModeState(true);
    if (found.resolvedAt) setShowResolved(true);
    setViewportId(found.anchor.breakpoint);
    setReveal({ id: found.id, at: Date.now() });
  }, [enabled, list.data, urlId, go, setViewportId]);

  // Opening a thread reads it, up to the newest comment it shows: a reply
  // that arrives after stays unread until it's shown too.
  const read = actions.read.mutate;
  const seen = open?.comments
    .filter((comment) => !comment.id.startsWith("pending-"))
    .at(-1)?.createdAt;
  const unread =
    open?.unread && canWrite && seen && !open.id.startsWith("pending-")
      ? { id: open.id, seen }
      : null;
  const unreadKey = unread && `${unread.id}@${unread.seen}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: unreadKey says when unread changed
  useEffect(() => {
    if (unread) read([unread]);
  }, [unreadKey, read]);

  /** C and Escape, from the editor's key handler: true when handled. */
  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (!enabled || isTyping(event.target)) return false;
      if (event.key === "Escape") {
        if (draft) setDraft(null);
        else if (openId) openThread(null);
        else if (mode) setModeState(false);
        else return false;
        return true;
      }
      // Comment mode doesn't edit: the block a thread selected isn't deleted.
      if (mode && (event.key === "Backspace" || event.key === "Delete")) {
        event.preventDefault();
        return true;
      }
      if (
        event.key.toLowerCase() === "c" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        setMode(!mode);
        return true;
      }
      return false;
    },
    [enabled, draft, openId, mode, openThread, setMode, setDraft],
  );

  return {
    pageId,
    enabled,
    canWrite,
    me,
    people: people.data?.people ?? [],
    /** Whether the admins who can be mentioned are known yet. */
    peopleLoaded: people.isSuccess,
    threads,
    loading: list.isPending,
    error: list.error,
    open,
    openId,
    openThread,
    saved,
    mode,
    setMode,
    showResolved,
    setShowResolved,
    draft,
    setDraft,
    draftInitial,
    draftDirty,
    reveal,
    viewportId,
    actions,
    onKey,
  };
}
export type CommentsState = ReturnType<typeof useComments>;

/** The threads shown: open ones, resolved ones too when asked, and the open one. */
export function shownThreads(state: CommentsState) {
  return state.threads.filter(
    (thread) =>
      !thread.resolvedAt || state.showResolved || thread.id === state.openId,
  );
}
