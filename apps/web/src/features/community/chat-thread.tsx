/*
 * A chat message's thread beside the chat (PRD 118 part B, the wave pass).
 * Opening it keeps the chat in view: the message, its replies and a plain
 * box to reply in sit in a panel at the chat's side, and take the whole
 * screen on a phone. Which thread is open is in the address
 * (`?thread=<message id>`), so it can be linked to and Back closes it;
 * Escape and the close button close it too, and put the member back on the
 * message's thread link. The message's own address, which the bell, emails
 * and search link to, opens it here.
 *
 * Replies arrive live on the chat's own channel (`chat.changed` names the
 * thread), and the thread is marked read when it opens and as others'
 * replies arrive while it's in view. Editing is in a box like the chat's;
 * moderation is the post page's for a chat message: pin, close, approve,
 * hide, restore and delete, earlier versions, Report and Mute. A chat
 * message can't move to another space, and has no title, quotes or answers.
 */
import {
  type CommunityOverview,
  type CommunityReply,
  type CommunityThread,
  communityHref,
  type SpaceCard,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, Lock, Pin, X } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError } from "../../lib/auth-client";
import { useMediaQuery } from "../../lib/media-query";
import { sessionOptions } from "../auth/queries";
import {
  AuthorBadge,
  AuthorName,
  Avatar,
  CommunityMarkdown,
  ConfirmButton,
  Reactions,
  When,
} from "./body";
import {
  ChatComposer,
  type ChatDraft,
  ChatEditBox,
  ChatSpace,
  useLiveChat,
  useSoon,
} from "./chat";
import { ApprovalButtons } from "./moderation";
import {
  communityKey,
  markThreadRead,
  overviewOptions,
  problemOf,
  threadOptions,
} from "./queries";
import {
  actionLabels,
  Edited,
  History,
  MemberActions,
  Removed,
  useModerate,
} from "./thread";
import {
  ChatThreadContext,
  openThreadOf,
  threadHref,
  threadPanelId,
  threadParam,
} from "./thread-link";

/* The address ---------------------------------------------------------------- */

/** A history entry: its place in the tab's history and its address. */
export type ThreadEntry = { index: number; href: string };

/** An address without its open thread or hash, its search in a set order. */
function withoutThread(href: string): string {
  const url = new URL(href, "http://chat.invalid");
  url.searchParams.delete(threadParam);
  url.searchParams.sort();
  return `${url.pathname}${url.search}`;
}

/**
 * Whether closing the thread at `now` steps back in the tab's history: when
 * it was opened from `from` (the chat with no thread open) one entry
 * before, so Back and Forward still close and reopen it and there's no
 * second entry like the chat's to step through. A thread opened from a link
 * or a reload replaces its entry instead.
 */
export function closesBack(from: ThreadEntry | null, now: ThreadEntry) {
  return (
    !!from &&
    now.index === from.index + 1 &&
    withoutThread(from.href) === withoutThread(now.href)
  );
}

/* Opening and closing -------------------------------------------------------- */

/** The link in the chat that opens message `id`'s thread. */
function threadLinkOf(id: string) {
  for (const element of document.querySelectorAll<HTMLElement>(
    "[data-thread-of]",
  ))
    if (element.dataset.threadOf === id) return element;
  return null;
}

/** Where the page's layout puts the thread over the chat, not beside it. */
export const phoneQuery = "(max-width: 809.98px)";

/** A chat space, with the thread in the address open beside it. */
export function ChatWithThread({
  space,
  base,
  overview,
}: {
  space: SpaceCard;
  base: string;
  overview: CommunityOverview;
}) {
  const router = useRouter();
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const open = openThreadOf(searchStr);
  const phone = useMediaQuery(phoneQuery);
  // The chat's entry a thread was opened from, to close it by stepping back.
  const from = useRef<ThreadEntry | null>(null);
  // A close on its way, so a second (Escape and the dialog's cancel) waits,
  // and a thread opened meanwhile opens once it has landed: the address
  // only changes when the step back does.
  const closing = useRef(false);
  const queued = useRef<string | null>(null);
  // What's typed in each thread's box, kept while it's closed or redrawn
  // (a phone turned, a window narrowed).
  const drafts = useRef(new Map<string, ChatDraft>()).current;
  const entry = useCallback(
    (): ThreadEntry => ({
      index: router.history.location.state.__TSR_index,
      href: router.history.location.href,
    }),
    [router],
  );
  const go = useCallback(
    (id: string | null, replace: boolean) => {
      const at = router.history.location;
      void router.navigate({
        href: threadHref(at.pathname, at.search, id),
        replace,
        resetScroll: false,
        viewTransition: false,
      });
    },
    [router],
  );
  const openThread = useCallback(
    (id: string) => {
      if (closing.current) {
        queued.current = id;
        return;
      }
      const now = openThreadOf(router.history.location.search);
      if (now === id) {
        document.getElementById(`thread-heading-${id}`)?.focus();
        return;
      }
      // One entry for the thread: another opened from it takes its place.
      if (!now) from.current = entry();
      go(id, !!now);
    },
    [router, entry, go],
  );
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (closesBack(from.current, entry())) router.history.back();
    else go(null, true);
  }, [router, entry, go]);

  // Closed (the button, Escape or Back): back to the message's link, or on
  // to the thread opened while it closed.
  const shown = useRef(open);
  useEffect(() => {
    const was = shown.current;
    shown.current = open;
    closing.current = false;
    const next = queued.current;
    queued.current = null;
    if (next && !open) openThread(next);
    else if (was && !open) threadLinkOf(was)?.focus();
  }, [open, openThread]);

  const state = useMemo(
    () => ({ open, base, space: space.slug, openThread }),
    [open, base, space.slug, openThread],
  );
  const panel = open && (
    <ThreadPanel
      key={open}
      postId={open}
      space={space}
      base={base}
      overview={overview}
      phone={phone}
      drafts={drafts}
      onClose={close}
    />
  );
  return (
    <ChatThreadContext.Provider value={state}>
      <div className="cm-chat-split" data-thread={open ? "" : undefined}>
        <ChatSpace space={space} base={base} overview={overview} />
        {panel &&
          (phone ? (
            <FullScreen label="Thread" onCancel={close}>
              {panel}
            </FullScreen>
          ) : (
            panel
          ))}
      </div>
    </ChatThreadContext.Provider>
  );
}

/** On a phone the thread covers the page, as a modal dialog. */
function FullScreen({
  label,
  onCancel,
  children,
}: {
  label: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Before the panel's own effects, so its heading takes the focus.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal?.();
    return () => element?.close?.();
  }, []);
  // Set while an Escape key press is being handled. The panel handles that
  // key itself (it closes, or leaves it to a draft or a picker), and WebKit
  // cancels a modal dialog on it even when the page has taken it: that
  // cancel is the key's, already dealt with. Cleared on the next task, so
  // any later close request (a back gesture) closes the thread.
  const escaping = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      escaping.current = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        escaping.current = false;
      });
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      clearTimeout(timer);
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="cm-tp-sheet"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        if (!escaping.current) onCancel();
      }}
    >
      {children}
    </dialog>
  );
}

/* The panel ------------------------------------------------------------------ */

/** Whether Escape there belongs to something else: a popover, or a draft. */
function escapeIsTaken(target: Element | null, panel: HTMLElement | null) {
  if (panel?.querySelector(".cm-pop")) return true;
  if (!target) return false;
  if (target.closest(".cm-pop, .cm-confirm, [contenteditable='true']"))
    return true;
  return (
    (target instanceof HTMLTextAreaElement ||
      target instanceof HTMLInputElement) &&
    target.value.trim() !== ""
  );
}

/**
 * Marks the thread read once it's in, and again when someone else's reply
 * arrives (live, or on a refetch) while it's in view; a tab that's hidden
 * marks it when it's shown again. The chat does the same for its messages.
 */
function useMarkThreadRead(postId: string, latest: string | null) {
  const client = useQueryClient();
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (latest === null) return;
    const check = () => {
      if (document.visibilityState === "hidden" || marked.current === latest)
        return;
      marked.current = latest;
      markThreadRead(postId)
        .then(() =>
          Promise.all([
            client.invalidateQueries({ queryKey: overviewOptions.queryKey }),
            client.invalidateQueries({ queryKey: [...communityKey, "feed"] }),
          ]),
        )
        .catch(() => {});
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [postId, latest, client]);
}

/**
 * The replies flagged "New" while the thread is open: those the reader
 * hadn't read when it opened, and those that came in while the tab was
 * hidden. One that arrives while they're looking is read as it comes, so
 * it isn't. The flags stay until the thread is closed, whatever a refetch
 * after the read says.
 */
function useNewReplies(replies: CommunityReply[] | undefined) {
  const seen = useRef<Set<string> | null>(null);
  const fresh = useRef(new Set<string>());
  if (replies) {
    const looking =
      !!seen.current &&
      typeof document !== "undefined" &&
      document.visibilityState !== "hidden";
    seen.current ??= new Set();
    for (const reply of replies) {
      if (seen.current.has(reply.id)) continue;
      seen.current.add(reply.id);
      if (reply.unread && !looking) fresh.current.add(reply.id);
    }
  }
  return fresh.current;
}

function ThreadPanel({
  postId,
  space,
  base,
  overview,
  phone,
  drafts,
  onClose,
}: {
  postId: string;
  space: SpaceCard;
  base: string;
  overview: CommunityOverview;
  phone: boolean;
  drafts: Map<string, ChatDraft>;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const router = useRouter();
  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const headingId = `thread-heading-${postId}`;
  const writable = overview.signedIn && !overview.readOnly;
  const me = useQuery(sessionOptions).data?.user?.id ?? null;
  const thread = useQuery(threadOptions(postId));
  const data = thread.data;

  // Live: the chat's channel names the thread that changed.
  const threadKey = threadOptions(postId).queryKey;
  const refresh = useSoon(
    () => void client.invalidateQueries({ queryKey: threadKey }),
  );
  useLiveChat(space.id, (threadId) => {
    if (!threadId || threadId === postId) refresh();
  });

  const fromOthers = data?.replies.filter(
    (reply) => reply.author.id !== me && !reply.removed,
  );
  useMarkThreadRead(
    postId,
    writable && data ? (fromOthers?.at(-1)?.id ?? data.post.id) : null,
  );
  const fresh = useNewReplies(data?.replies);

  // The heading takes the focus, so Escape and a reader start here.
  useEffect(() => {
    document.getElementById(headingId)?.focus({ preventScroll: true });
  }, [headingId]);

  // Escape closes it from inside, or from nowhere in particular, unless a
  // popover, a confirm or a draft there has it. What's there is read as the
  // key goes down, before a popover or a confirm closes itself; either way
  // the key is spent here, so on a phone the dialog's own close (its
  // `cancel`) doesn't close the thread around a draft.
  useEffect(() => {
    let taken: boolean | null = null;
    const onDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target instanceof Element ? event.target : null;
      const panel = root.current;
      // In the panel, or around it: the page, or on a phone its dialog.
      const ours =
        !!target &&
        !!panel &&
        (panel.contains(target) || target.contains(panel));
      taken = ours ? escapeIsTaken(target, panel) : null;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || taken === null) return;
      const wasTaken = taken;
      taken = null;
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (!wasTaken) onClose();
    };
    document.addEventListener("keydown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // A message from another space, by a made-up address: its own page.
  const elsewhere =
    data && data.post.space.id !== space.id ? data.post.space.slug : null;
  useEffect(() => {
    if (elsewhere)
      void router.navigate({
        href: communityHref.post(base, elsewhere, postId),
        replace: true,
      });
  }, [elsewhere, router, base, postId]);

  // Kept at the newest reply unless the member has scrolled up to read; a
  // link to one reply scrolls to it once.
  const stick = useRef(true);
  const loaded = !!data;
  const newest = data?.replies.at(-1)?.id;
  const hash = useRef(
    typeof window === "undefined" ? "" : window.location.hash.slice(1),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new reply
  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    const linked = hash.current.startsWith("reply-")
      ? document.getElementById(hash.current)
      : null;
    if (linked && element.contains(linked)) {
      // The panel scrolls to it, not the page.
      hash.current = "";
      stick.current = false;
      const offset =
        linked.getBoundingClientRect().top -
        element.getBoundingClientRect().top;
      element.scrollTop +=
        offset - (element.clientHeight - linked.offsetHeight) / 2;
    } else if (stick.current) element.scrollTop = element.scrollHeight;
  }, [loaded, newest]);
  const toNewest = () => {
    stick.current = true;
    const element = body.current;
    if (element) element.scrollTop = element.scrollHeight;
  };

  const close = phone ? (
    <button
      type="button"
      className="cm-tool cm-tp-back"
      aria-label={`Back to ${space.name}`}
      onClick={onClose}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      <span className="cm-tp-back-name">
        {space.emoji ? `${space.emoji} ` : ""}
        {space.name}
      </span>
    </button>
  ) : (
    <button
      type="button"
      className="cm-icon-button"
      aria-label="Close the thread"
      title="Close the thread (Esc)"
      onClick={onClose}
    >
      <X size={18} aria-hidden="true" />
    </button>
  );

  // A refetch (every few seconds, and on each live change) that fails on
  // the way keeps the thread and what's typed in its box; one that says the
  // message is gone or out of reach doesn't.
  const { error } = thread;
  const gone =
    error instanceof ApiError && (error.status === 404 || error.status === 403);
  let content: ReactNode;
  if ((!data && !error) || elsewhere)
    content = (
      <div className="cm-tp-body" aria-busy="true">
        <div className="cm-skeleton cm-tp-skeleton" />
        <span className="cm-sr">Loading the thread</span>
      </div>
    );
  else if (!data || gone)
    content = (
      <div className="cm-tp-body">
        <p className="cm-tp-gone" role="alert">
          {error instanceof ApiError && error.status === 404
            ? "This message isn't here. It may have been removed."
            : problemOf(error)}
        </p>
      </div>
    );
  else {
    const { post, replies, names } = data;
    content = (
      <>
        <div
          ref={body}
          className="cm-tp-body"
          onScroll={(event) => {
            const element = event.currentTarget;
            stick.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              80;
          }}
        >
          <ThreadItem
            item={post}
            names={names}
            space={space}
            overview={overview}
            canReact={writable}
            onRemoved={onClose}
          />
          <p className="cm-room-day cm-tp-count">
            <span>
              {replies.length === 0
                ? "No replies yet"
                : replies.length === 1
                  ? "1 reply"
                  : `${replies.length} replies`}
            </span>
          </p>
          {replies.length > 0 && (
            <ol className="cm-tp-replies" aria-label="Replies, oldest first">
              {replies.map((reply) => (
                <li key={reply.id}>
                  <ThreadItem
                    item={reply}
                    names={names}
                    space={space}
                    overview={overview}
                    canReact={writable}
                    fresh={fresh.has(reply.id)}
                  />
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="cm-tp-foot">
          {post.closed && (
            <p className="cm-note">
              {post.can.reply
                ? "Replies are closed. As a moderator, you can still reply."
                : "Replies are closed."}
            </p>
          )}
          {writable && post.can.reply ? (
            <ChatComposer
              space={space}
              thread={post.id}
              drafts={drafts}
              onSent={toNewest}
            />
          ) : (
            !post.closed &&
            data.replyNote && <p className="cm-note">{data.replyNote}</p>
          )}
        </div>
      </>
    );
  }

  return (
    <section
      ref={root}
      id={threadPanelId}
      className="cm-tp"
      aria-labelledby={headingId}
      data-phone={phone || undefined}
    >
      <header className="cm-tp-head">
        {phone && close}
        <h2 id={headingId} className="cm-tp-title" tabIndex={-1}>
          Thread
        </h2>
        {!phone && (
          <span className="cm-muted cm-small cm-tp-space">
            {space.emoji ? `${space.emoji} ` : ""}
            {space.name}
          </span>
        )}
        {!phone && close}
      </header>
      {content}
    </section>
  );
}

type Item = CommunityThread["post"] | CommunityReply;
const isPost = (item: Item): item is CommunityThread["post"] => "space" in item;

/**
 * The message or one of its replies, as the chat draws a message: its
 * reactions, and its actions (edit in the chat's box; approve, hide,
 * restore and delete; earlier versions; Report and Mute; and on the
 * message, pin and close).
 */
function ThreadItem({
  item,
  names,
  space,
  overview,
  canReact,
  fresh = false,
  onRemoved,
}: {
  item: Item;
  names: Record<string, string>;
  space: SpaceCard;
  overview: CommunityOverview;
  canReact: boolean;
  /** A reply the reader hadn't seen: flagged "New". */
  fresh?: boolean;
  /** The message gone for its author, who can't see it deleted. */
  onRemoved?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const message = isPost(item);
  const act = useModerate(item.id, (action) => {
    if (message && action === "delete" && !item.can.moderate) onRemoved?.();
  });
  const id = useId();
  const { can, removed } = item;
  // Saved or not, the box gives its place back to Edit, which takes focus.
  const edit = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    edit.current?.focus();
  }, [editing]);
  const doneEditing = () => {
    refocus.current = true;
    setEditing(false);
  };
  return (
    <article
      id={message ? undefined : `reply-${item.id}`}
      className="cm-room-msg cm-tp-item"
      data-message={message || undefined}
      data-removed={removed?.kind}
      aria-labelledby={`${id}-by`}
    >
      <Avatar author={item.author} size={32} />
      <div className="cm-room-main">
        <p className="cm-room-meta" id={`${id}-by`}>
          <AuthorName author={item.author} />
          <AuthorBadge role={item.author.role} level={item.author.level} />
          <span aria-hidden="true"> · </span>
          <span className="cm-sr">, </span>
          <When at={item.createdAt} />
          <Edited at={item.editedAt} />
          {message && item.pinned && (
            <span className="cm-flag">
              <Pin size={12} aria-hidden="true" />
              Pinned
            </span>
          )}
          {message && item.closed && (
            <span className="cm-flag">
              <Lock size={12} aria-hidden="true" />
              Closed
            </span>
          )}
          {fresh && (
            <span className="cm-flag" data-tone="new">
              New
            </span>
          )}
        </p>
        {removed && <Removed removed={removed} />}
        {editing ? (
          <ChatEditBox
            postId={item.id}
            space={space}
            body={item.body}
            label={message ? "message" : "reply"}
            onDone={doneEditing}
          />
        ) : (
          <div className="cm-room-body">
            <CommunityMarkdown body={item.body} names={names} />
          </div>
        )}
        <div className="cm-room-foot">
          <Reactions
            postId={item.id}
            reactions={item.reactions}
            canReact={canReact && !removed}
          />
          <div className="cm-actions-row cm-room-actions">
            {can.edit && !editing && (
              <button
                ref={edit}
                type="button"
                className="cm-action"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            )}
            {can.moderate && removed?.kind === "held" && (
              <ApprovalButtons postId={item.id} />
            )}
            {message && can.moderate && !removed && (
              <>
                <button
                  type="button"
                  className="cm-action"
                  disabled={act.isPending}
                  onClick={() => act.mutate(item.pinned ? "unpin" : "pin")}
                >
                  {item.pinned ? actionLabels.unpin : actionLabels.pin}
                </button>
                <button
                  type="button"
                  className="cm-action"
                  disabled={act.isPending}
                  onClick={() => act.mutate(item.closed ? "reopen" : "close")}
                >
                  {item.closed ? actionLabels.reopen : actionLabels.close}
                </button>
              </>
            )}
            {can.moderate && !removed && (
              <button
                type="button"
                className="cm-action"
                disabled={act.isPending}
                onClick={() => act.mutate("hide")}
              >
                {actionLabels.hide}
              </button>
            )}
            {can.moderate && removed?.kind === "hidden" && (
              <button
                type="button"
                className="cm-action"
                disabled={act.isPending}
                onClick={() => act.mutate("unhide")}
              >
                {actionLabels.unhide}
              </button>
            )}
            {can.moderate && removed?.kind === "deleted" && (
              <button
                type="button"
                className="cm-action"
                disabled={act.isPending}
                onClick={() => act.mutate("restore")}
              >
                {actionLabels.restore}
              </button>
            )}
            {can.delete && (
              <ConfirmButton
                label="Delete"
                question={
                  message
                    ? "Delete this message? Members won't see it or its thread."
                    : "Delete this reply?"
                }
                disabled={act.isPending}
                onConfirm={() => act.mutate("delete")}
              />
            )}
            <MemberActions
              postId={item.id}
              author={item.author}
              removed={!!removed}
              overview={overview}
              spaceId={space.id}
              moderator={can.moderate}
            />
            {(can.edit || can.moderate) && (
              <History postId={item.id} names={names} />
            )}
          </div>
        </div>
        {act.isError && (
          <p role="alert" className="cm-problem">
            {problemOf(act.error)}
          </p>
        )}
      </div>
    </article>
  );
}
