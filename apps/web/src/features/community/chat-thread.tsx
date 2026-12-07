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
 * thread), and opening the thread marks it read, as the post page does.
 * Moderation is the chat's: edit, approve, hide, restore and delete, with
 * Report and Mute. Pin stays on the message in the chat, and a chat thread
 * has no title, quotes, answers or earlier versions to show.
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
import { ArrowLeft, Pin, X } from "lucide-react";
import {
  createContext,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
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
import { ChatComposer, ChatSpace, useLiveChat, useSoon } from "./chat";
import { EditComposer } from "./composer";
import { ApprovalButtons } from "./moderation";
import {
  markThreadRead,
  overviewOptions,
  problemOf,
  threadOptions,
} from "./queries";
import {
  actionLabels,
  Edited,
  MemberActions,
  Removed,
  useModerate,
} from "./thread";

/* The address ---------------------------------------------------------------- */

/** The search parameter that holds the open thread. */
export const threadParam = "thread";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The message whose thread an address's search opens, or null. */
export function openThreadOf(search: string): string | null {
  const value = new URLSearchParams(search)
    .get(threadParam)
    ?.trim()
    .toLowerCase();
  return value && uuidPattern.test(value) ? value : null;
}

/**
 * The address with the thread of message `id` open, or none for null. The
 * search's other parameters stay; the hash (a reply to scroll to) only when
 * it's given.
 */
export function threadHref(
  pathname: string,
  search: string,
  id: string | null,
  hash = "",
): string {
  const params = new URLSearchParams(search);
  if (id) params.set(threadParam, id);
  else params.delete(threadParam);
  const query = params.toString();
  const anchor = hash.replace(/^#/, "");
  return `${pathname}${query ? `?${query}` : ""}${anchor ? `#${anchor}` : ""}`;
}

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

type ChatThreadState = {
  /** The message whose thread is open. */
  open: string | null;
  base: string;
  space: string;
  openThread: (id: string) => void;
};
const ChatThreadContext = createContext<ChatThreadState | null>(null);

/**
 * A link to a chat message's thread: in the chat, it opens the thread
 * beside it (a click with a modifier still opens a tab); elsewhere it's the
 * message's own address.
 */
export function useThreadLink(base: string, space: string, id: string) {
  const state = useContext(ChatThreadContext);
  if (!state || state.space !== space)
    return {
      href: communityHref.post(base, space, id),
      onClick: undefined,
      open: false,
    };
  return {
    href: threadHref(communityHref.space(base, space), "", id),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      state.openThread(id);
    },
    open: state.open === id,
  };
}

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
  // A close on its way, so a second (Escape and the dialog's cancel) waits.
  const closing = useRef(false);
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

  // Closed (the button, Escape or Back): back to the message's link.
  const shown = useRef(open);
  useEffect(() => {
    const was = shown.current;
    shown.current = open;
    closing.current = false;
    if (was && !open) threadLinkOf(was)?.focus();
  }, [open]);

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
  return (
    <dialog
      ref={dialog}
      className="cm-tp-sheet"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      {children}
    </dialog>
  );
}

/**
 * A chat message's own address (`/community/<space>/<id>`, as the bell,
 * emails and search link to it) opens its thread beside the chat.
 */
export function ToChatThread({
  base,
  space,
  post,
}: {
  base: string;
  space: string;
  post: string;
}) {
  const router = useRouter();
  const hash = useRouterState({ select: (s) => s.location.hash });
  useEffect(() => {
    void router.navigate({
      href: threadHref(communityHref.space(base, space), "", post, hash),
      replace: true,
      viewTransition: false,
      // The panel scrolls to a linked reply itself, not the page.
      hashScrollIntoView: false,
    });
  }, [router, base, space, post, hash]);
  return (
    <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
      <span className="cm-sr">Opening the thread</span>
    </div>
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
 * arrives while it's in view (the chat does the same for its messages).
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
          client.invalidateQueries({ queryKey: overviewOptions.queryKey }),
        )
        .catch(() => {});
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [postId, latest, client]);
}

function ThreadPanel({
  postId,
  space,
  base,
  overview,
  phone,
  onClose,
}: {
  postId: string;
  space: SpaceCard;
  base: string;
  overview: CommunityOverview;
  phone: boolean;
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

  // The heading takes the focus, so Escape and a reader start here.
  useEffect(() => {
    document.getElementById(headingId)?.focus({ preventScroll: true });
  }, [headingId]);

  // Escape closes it from inside, or from nowhere in particular.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      const inside = !!target && !!root.current?.contains(target);
      if (!inside && target !== document.body) return;
      if (escapeIsTaken(target, root.current)) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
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

  let content: ReactNode;
  if (thread.isPending || elsewhere)
    content = (
      <div className="cm-tp-body" aria-busy="true">
        <div className="cm-skeleton cm-tp-skeleton" />
        <span className="cm-sr">Loading the thread</span>
      </div>
    );
  else if (thread.isError)
    content = (
      <div className="cm-tp-body">
        <p className="cm-tp-gone" role="alert">
          {thread.error instanceof ApiError && thread.error.status === 404
            ? "This message isn't here. It may have been removed."
            : problemOf(thread.error)}
        </p>
      </div>
    );
  else {
    const { post, replies, names } = thread.data;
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
                  />
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="cm-tp-foot">
          {writable && post.can.reply ? (
            <ChatComposer space={space} thread={post.id} onSent={toNewest} />
          ) : (
            thread.data.replyNote && (
              <p className="cm-note">{thread.data.replyNote}</p>
            )
          )}
        </div>
      </>
    );
  }

  return (
    <section
      ref={root}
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
 * reactions, and the actions a chat has (edit, approve, hide, restore and
 * delete; Report and Mute).
 */
function ThreadItem({
  item,
  names,
  space,
  overview,
  canReact,
  onRemoved,
}: {
  item: Item;
  names: Record<string, string>;
  space: SpaceCard;
  overview: CommunityOverview;
  canReact: boolean;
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
          {!message && item.unread && (
            <span className="cm-flag" data-tone="new">
              New
            </span>
          )}
        </p>
        {removed && <Removed removed={removed} />}
        {editing ? (
          <EditComposer
            postId={item.id}
            space={space.slug}
            body={item.body}
            label={message ? "Message" : "Reply"}
            onDone={() => setEditing(false)}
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
