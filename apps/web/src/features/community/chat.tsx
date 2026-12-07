/*
 * A chat space (PRD 118, part B): short messages, newest at the bottom,
 * live on the real-time channel. Each message has its own thread (its
 * replies, opened beside the chat: chat-thread.tsx), reactions and
 * mentions; the space's slow mode, held first messages, mutes and
 * moderators work as they do on posts.
 * The stream only says that something changed (`chat.changed`): the chat
 * is read again through the API, which decides what this member may see.
 */
import {
  type CommunityChat,
  type CommunityChatMessage,
  type CommunityOverview,
  communityLimits,
  mentionMarkdown,
  realtimeTopic,
  type SpaceCard,
} from "@repo/contracts";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { MessageSquare, Pin } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useRealtimeEvent, useRealtimeTopic } from "../../lib/realtime";
import { sessionOptions } from "../auth/queries";
import { SiteLink } from "../site/kit/editable";
import {
  AuthorBadge,
  AuthorName,
  Avatar,
  CommunityMarkdown,
  ConfirmButton,
  Reactions,
  When,
} from "./body";
import { MentionButton, SlowModeNote } from "./composer";
import { ApprovalButtons } from "./moderation";
import {
  chatKey,
  chatOptions,
  communityKey,
  createPost,
  editPost,
  markChatRead,
  overviewOptions,
  problemOf,
  replyTo,
  threadOptions,
} from "./queries";
import {
  actionLabels,
  Edited,
  MemberActions,
  Removed,
  useModerate,
} from "./thread";
import { useThreadLink } from "./thread-link";

/** Messages from one person this close together share one heading. */
const groupGapMs = 5 * 60_000;
/** Up to how long a tab waits to refetch after `reset`. */
export const resetSpreadMs = 5_000;

/**
 * Runs `run` once, shortly after the first of a burst of calls: `ms` later,
 * or as long as `ms()` says each time (a spread delay).
 */
export function useSoon(run: () => void, ms: number | (() => number) = 300) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(run);
  useLayoutEffect(() => {
    latest.current = run;
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(
      () => {
        timer.current = null;
        latest.current();
      },
      typeof ms === "function" ? ms() : ms,
    );
  }, [ms]);
}

/**
 * Listens on a chat space's topic while mounted (null for none), calling
 * `refresh` with the thread that changed, or null when everything on
 * screen should be read again (the stream (re)opened, or missed too much).
 */
export function useLiveChat(
  spaceId: string | null,
  refresh: (threadId: string | null) => void,
) {
  useRealtimeTopic(spaceId ? realtimeTopic.space(spaceId) : null);
  useRealtimeEvent("chat.changed", ({ data }) => {
    if (spaceId && data.spaceId === spaceId) refresh(data.threadId);
  });
  useRealtimeEvent("ready", () => {
    if (spaceId) refresh(null);
  });
  useRealtimeEvent("reset", () => {
    if (spaceId) setTimeout(() => refresh(null), Math.random() * resetSpreadMs);
  });
}

/** Each "@Name" picked with Mention becomes a mention the server knows. */
function withMentions(body: string, picked: { id: string; name: string }[]) {
  if (!picked.length) return body;
  const byName = new Map(picked.map((person) => [`@${person.name}`, person]));
  // Longest first, in one pass, so "@Ann Lee" isn't read as "@Ann".
  const pattern = new RegExp(
    [...byName.keys()]
      .sort((a, b) => b.length - a.length)
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|"),
    "g",
  );
  return body.replace(pattern, (name) => {
    const person = byName.get(name);
    return person ? mentionMarkdown(person) : name;
  });
}

const dayKey = (iso: string) => new Date(iso).toDateString();

/** "Today", "Yesterday", or the date. */
function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

export function Clock({ at }: { at: string }) {
  return (
    <time
      dateTime={at}
      title={new Date(at).toLocaleString()}
      suppressHydrationWarning
    >
      {new Date(at).toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      })}
    </time>
  );
}

function ChatMessage({
  message,
  space,
  base,
  overview,
  names,
  grouped,
  canReact,
}: {
  message: CommunityChatMessage;
  space: SpaceCard;
  base: string;
  overview: CommunityOverview;
  names: CommunityChat["names"];
  grouped: boolean;
  canReact: boolean;
}) {
  const { editing, start, done, edit } = useEditInPlace();
  const act = useModerate(message.id);
  const { can, removed } = message;
  const { open, ...thread } = useThreadLink(base, space.slug, message.id);
  return (
    <article
      id={`message-${message.id}`}
      className="cm-room-msg"
      data-grouped={grouped || undefined}
      data-removed={removed?.kind}
      data-open={open || undefined}
    >
      {grouped ? (
        <span className="cm-room-gutter">
          <Clock at={message.createdAt} />
        </span>
      ) : (
        <Avatar author={message.author} size={32} />
      )}
      <div className="cm-room-main">
        {grouped ? (
          <span className="cm-sr">{message.author.name}, </span>
        ) : (
          <p className="cm-room-meta">
            <AuthorName author={message.author} />
            <AuthorBadge
              role={message.author.role}
              level={message.author.level}
            />
            <span aria-hidden="true"> · </span>
            <span className="cm-sr">, </span>
            <Clock at={message.createdAt} />
            <Edited at={message.editedAt} />
            {message.pinned && (
              <span className="cm-flag">
                <Pin size={12} aria-hidden="true" />
                Pinned
              </span>
            )}
          </p>
        )}
        {removed && <Removed removed={removed} />}
        {editing ? (
          <ChatEditBox
            postId={message.id}
            space={space}
            body={message.body}
            label="message"
            onDone={done}
          />
        ) : (
          <div className="cm-room-body">
            <CommunityMarkdown body={message.body} names={names} />
            {grouped && message.editedAt && (
              <span className="cm-muted cm-small">
                <Edited at={message.editedAt} />
              </span>
            )}
          </div>
        )}
        <div className="cm-room-foot">
          <Reactions
            postId={message.id}
            reactions={message.reactions}
            canReact={canReact && !removed}
          />
          {message.replies > 0 ? (
            <SiteLink
              {...thread}
              className="cm-room-thread"
              data-thread-of={message.id}
            >
              <MessageSquare size={14} aria-hidden="true" />
              {message.replies === 1 ? "1 reply" : `${message.replies} replies`}
              {message.lastReplyAt && (
                <span className="cm-muted">
                  {" "}
                  · last <When at={message.lastReplyAt} />
                </span>
              )}
            </SiteLink>
          ) : (
            can.reply && (
              <SiteLink
                {...thread}
                className="cm-action cm-room-reply"
                data-thread-of={message.id}
              >
                <MessageSquare size={14} aria-hidden="true" />
                Reply in thread
              </SiteLink>
            )
          )}
          <div className="cm-actions-row cm-room-actions">
            {can.edit && !editing && (
              <button
                ref={edit}
                type="button"
                className="cm-action"
                onClick={start}
              >
                Edit
              </button>
            )}
            {can.moderate && removed?.kind === "held" && (
              <ApprovalButtons postId={message.id} />
            )}
            {can.moderate && !removed && (
              <>
                <button
                  type="button"
                  className="cm-action"
                  disabled={act.isPending}
                  onClick={() => act.mutate(message.pinned ? "unpin" : "pin")}
                >
                  {message.pinned ? actionLabels.unpin : actionLabels.pin}
                </button>
                <button
                  type="button"
                  className="cm-action"
                  disabled={act.isPending}
                  onClick={() => act.mutate("hide")}
                >
                  {actionLabels.hide}
                </button>
              </>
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
                question="Delete this message? Members won't see it or its thread."
                disabled={act.isPending}
                onConfirm={() => act.mutate("delete")}
              />
            )}
            <MemberActions
              postId={message.id}
              author={message.author}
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

/** What's typed in a box, and who it mentions. */
export type ChatDraft = {
  text: string;
  picked: { id: string; name: string }[];
};

/**
 * The chat's box: a message to the space, or with `thread`, a reply in that
 * message's thread (the thread beside the chat). With `drafts`, what's typed
 * is kept there under the thread, for when the box is drawn again.
 */
export function ChatComposer({
  space,
  thread,
  drafts,
  onSent,
}: {
  space: SpaceCard;
  thread?: string;
  drafts?: Map<string, ChatDraft>;
  onSent: () => void;
}) {
  const id = useId();
  const client = useQueryClient();
  const box = useRef<HTMLTextAreaElement>(null);
  const kept = drafts?.get(thread ?? space.id);
  const [text, setText] = useState(kept?.text ?? "");
  const [picked, setPicked] = useState(kept?.picked ?? []);
  useEffect(() => {
    const key = thread ?? space.id;
    if (!drafts) return;
    if (text) drafts.set(key, { text, picked });
    else drafts.delete(key);
  }, [drafts, thread, space.id, text, picked]);
  const [held, setHeld] = useState(false);
  // The text as typed when it was sent, before mentions were written in.
  const sent = useRef("");
  const send = useMutation({
    mutationFn: (body: string): Promise<{ held: boolean }> =>
      thread
        ? replyTo(thread, { body, quoteId: null })
        : createPost(space.slug, {
            title: "",
            body,
            link: null,
            question: false,
            poll: null,
          }),
    onSuccess: (made) => {
      // Clear only what was sent: anything typed while it sent stays.
      if (box.current?.value.trim() === sent.current) {
        setText("");
        setPicked([]);
      }
      setHeld(made.held);
      if (thread)
        void client.invalidateQueries({
          queryKey: threadOptions(thread).queryKey,
        });
      void client.invalidateQueries({ queryKey: chatKey(space.slug) });
      onSent();
    },
  });
  const what = thread ? "Reply" : `Message ${space.name}`;
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const typed = text.trim();
    const body = withMentions(typed, picked);
    if (!body || send.isPending) return;
    sent.current = typed;
    send.mutate(body);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter starts a new line.
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    submit();
  };
  return (
    <form
      className="cm-room-box"
      onSubmit={submit}
      aria-label={
        thread ? "Reply in thread" : `Send a message to ${space.name}`
      }
    >
      <div className="cm-message-box">
        <label htmlFor={id} className="cm-sr">
          {what}
        </label>
        <textarea
          ref={box}
          id={id}
          className="cm-input cm-textarea"
          rows={2}
          value={text}
          maxLength={communityLimits.chatMessage}
          placeholder={thread ? "Reply…" : what}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={send.isPending || !text.trim()}
        >
          {send.isPending ? "Sending…" : "Send"}
        </button>
      </div>
      <div className="cm-room-tools">
        <MentionButton
          space={space.slug}
          onPick={(person) => {
            setPicked((now) => [
              ...now.filter((each) => each.id !== person.id),
              person,
            ]);
            setText((now) => {
              const gap = !now || /\s$/.test(now) ? "" : " ";
              return `${now}${gap}@${person.name} `;
            });
            requestAnimationFrame(() => box.current?.focus());
          }}
        />
        <SlowModeNote seconds={space.moderator ? 0 : space.slowModeSeconds} />
      </div>
      {held && (
        <p className="cm-note" role="status">
          Your {thread ? "reply" : "message"} is waiting for a moderator's
          approval. Until then only you and the moderators see it.
        </p>
      )}
      {send.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(send.error)}
        </p>
      )}
    </form>
  );
}

/** A body's mentions as typed in the box ("@Name"), and who they are. */
function asTyped(body: string): ChatDraft {
  const picked = new Map<string, { id: string; name: string }>();
  const text = body.replace(
    /\[@([^\]\n]+)\]\(#member-([A-Za-z0-9_-]{1,100})\)/g,
    (_, name: string, id: string) => {
      picked.set(id, { id, name });
      return `@${name}`;
    },
  );
  return { text, picked: [...picked.values()] };
}

/**
 * Editing in place, in the chat and its thread: `start` swaps the text for a
 * `ChatEditBox`, and `done` (saved or not) swaps it back with focus on the
 * Edit button given `edit`.
 */
export function useEditInPlace() {
  const [editing, setEditing] = useState(false);
  const edit = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    edit.current?.focus();
  }, [editing]);
  const start = useCallback(() => setEditing(true), []);
  const done = useCallback(() => {
    refocus.current = true;
    setEditing(false);
  }, []);
  return { editing, start, done, edit };
}

/**
 * Edits a message or a reply in a box like the chat's: Enter saves (each
 * version is kept, as any edit's is), Escape puts it back as it was. Either
 * way `onDone` follows, for the caller to put focus back.
 */
export function ChatEditBox({
  postId,
  space,
  body,
  label,
  onDone,
}: {
  postId: string;
  space: SpaceCard;
  body: string;
  /** What's being edited: "message" or "reply". */
  label: string;
  onDone: () => void;
}) {
  const id = useId();
  const client = useQueryClient();
  const box = useRef<HTMLTextAreaElement>(null);
  const [start] = useState(() => asTyped(body));
  const [text, setText] = useState(start.text);
  const [picked, setPicked] = useState(start.picked);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  }, []);
  const save = useMutation({
    mutationFn: (next: string) => editPost(postId, { body: next }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: communityKey });
      onDone();
    },
  });
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const next = withMentions(text.trim(), picked);
    if (!next || save.isPending) return;
    if (next === body.trim()) onDone();
    else save.mutate(next);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      // Taken here, so the thread around it stays open.
      event.preventDefault();
      onDone();
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };
  return (
    <form className="cm-room-box" onSubmit={submit} aria-label="Edit">
      <div className="cm-message-box">
        <label htmlFor={id} className="cm-sr">
          Edit the {label}
        </label>
        <textarea
          ref={box}
          id={id}
          className="cm-input cm-textarea"
          rows={2}
          value={text}
          maxLength={communityLimits.chatMessage}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={save.isPending || !text.trim()}
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
      </div>
      <div className="cm-room-tools">
        <MentionButton
          space={space.slug}
          onPick={(person) => {
            setPicked((now) => [
              ...now.filter((each) => each.id !== person.id),
              person,
            ]);
            setText((now) => {
              const gap = !now || /\s$/.test(now) ? "" : " ";
              return `${now}${gap}@${person.name} `;
            });
            requestAnimationFrame(() => box.current?.focus());
          }}
        />
        <button type="button" className="cm-action" onClick={onDone}>
          Cancel
        </button>
        <span className="cm-muted cm-small">Enter saves, Esc cancels</span>
      </div>
      {save.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(save.error)}
        </p>
      )}
    </form>
  );
}

/**
 * Marks the chat read when someone else's latest message is one it hasn't
 * marked yet, while the tab is in view.
 */
function useMarkChatRead(slug: string | null, latest: string | null) {
  const client = useQueryClient();
  const marked = useRef<string | null>(null);
  const { mutate } = useMutation({
    mutationFn: (space: string) => markChatRead(space),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: overviewOptions.queryKey }),
  });
  useEffect(() => {
    if (!slug || !latest) return;
    const check = () => {
      if (document.visibilityState !== "visible" || marked.current === latest)
        return;
      marked.current = latest;
      mutate(slug);
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [slug, latest, mutate]);
}

export function ChatSpace({
  space,
  base,
  overview,
}: {
  space: SpaceCard;
  base: string;
  overview: CommunityOverview;
}) {
  const client = useQueryClient();
  const writable = overview.signedIn && !overview.readOnly;
  const me = useQuery(sessionOptions).data?.user?.id ?? null;
  // Live first; read again each minute in case the stream can't open.
  const chat = useInfiniteQuery({
    ...chatOptions(space.slug),
    refetchInterval: 60_000,
  });
  const refresh = useSoon(
    () => void client.invalidateQueries({ queryKey: chatKey(space.slug) }),
  );
  useLiveChat(space.id, refresh);
  const list = useRef<HTMLOListElement>(null);
  // Kept at the newest message unless the member has scrolled up to read.
  const stick = useRef(true);
  const [below, setBelow] = useState(false);
  // Where the list was before older messages loaded above it.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const first = chat.data?.pages[0];
  // The "New" line stays where it was when the chat opened.
  const since = useRef<string | null | undefined>(undefined);
  if (first && since.current === undefined) since.current = first.readAt;
  const messages = chat.data
    ? [...chat.data.pages].reverse().flatMap((page) => page.messages)
    : [];
  const fromOthers = messages.filter(
    (message) => message.author.id !== me && !message.removed,
  );
  useMarkChatRead(writable ? space.slug : null, fromOthers.at(-1)?.id ?? null);
  const newest = messages.at(-1)?.id;
  const loaded = chat.data?.pages.length ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new message or page
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    if (anchor.current) {
      element.scrollTop =
        element.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
    } else if (stick.current) element.scrollTop = element.scrollHeight;
    else setBelow(true);
  }, [newest, loaded]);
  const toBottom = () => {
    const element = list.current;
    stick.current = true;
    setBelow(false);
    if (element) element.scrollTop = element.scrollHeight;
  };

  if (chat.isPending)
    return (
      <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
        <span className="cm-sr">Loading the chat</span>
      </div>
    );
  if (chat.isError || !first)
    return (
      <div className="cm-empty" role="alert">
        <p>{problemOf(chat.error)}</p>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={() => void chat.refetch()}
        >
          Try again
        </button>
      </div>
    );
  const readAt = since.current;
  const firstNew = readAt
    ? messages.findIndex(
        (message) => message.createdAt > readAt && message.author.id !== me,
      )
    : -1;
  return (
    <div className="cm-room">
      {first.pinned.length > 0 && (
        <section className="cm-room-pinned" aria-label="Pinned messages">
          <h2 className="cm-section-title">
            <Pin size={14} aria-hidden="true" /> Pinned
          </h2>
          <ul>
            {first.pinned.map((message) => (
              <li key={message.id}>
                <span className="cm-strong">{message.author.name}: </span>
                <CommunityMarkdown body={message.body} names={first.names} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="cm-chat" aria-label={`Messages in ${space.name}`}>
        {chat.hasNextPage && (
          <button
            type="button"
            className="cm-action cm-chat-older"
            disabled={chat.isFetchingNextPage}
            onClick={() => {
              const element = list.current;
              if (element)
                anchor.current = {
                  height: element.scrollHeight,
                  top: element.scrollTop,
                };
              void chat.fetchNextPage();
            }}
          >
            {chat.isFetchingNextPage ? "Loading…" : "Load older messages"}
          </button>
        )}
        {messages.length === 0 ? (
          <p className="cm-muted cm-small cm-chat-empty">
            {space.canPost && writable
              ? "No messages yet. Say hello."
              : "No messages yet."}
          </p>
        ) : (
          <ol
            ref={list}
            className="cm-chat-list cm-room-list"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region takes focus for the keyboard
            tabIndex={0}
            aria-label="Messages, oldest first"
            onScroll={(event) => {
              const element = event.currentTarget;
              stick.current =
                element.scrollHeight -
                  element.scrollTop -
                  element.clientHeight <
                80;
              if (stick.current) setBelow(false);
            }}
          >
            {messages.map((message, index) => {
              const previous = messages[index - 1];
              const newDay =
                !previous ||
                dayKey(previous.createdAt) !== dayKey(message.createdAt);
              const grouped =
                !!previous &&
                !newDay &&
                index !== firstNew &&
                !!message.author.id &&
                previous.author.id === message.author.id &&
                !previous.removed &&
                Date.parse(message.createdAt) - Date.parse(previous.createdAt) <
                  groupGapMs;
              return (
                <li key={message.id}>
                  {newDay && (
                    <p className="cm-room-day">
                      <span>{dayLabel(message.createdAt)}</span>
                    </p>
                  )}
                  {index === firstNew && (
                    <p className="cm-room-new">
                      <span>New</span>
                    </p>
                  )}
                  <ChatMessage
                    message={message}
                    space={space}
                    base={base}
                    overview={overview}
                    names={first.names}
                    grouped={grouped}
                    canReact={writable}
                  />
                </li>
              );
            })}
          </ol>
        )}
        {below && (
          <button
            type="button"
            className="cm-room-jump site-btn"
            data-variant="dark"
            onClick={toBottom}
          >
            New messages
          </button>
        )}
      </section>
      {writable && space.canPost ? (
        <ChatComposer space={space} onSent={toBottom} />
      ) : (
        first.note && <p className="cm-note">{first.note}</p>
      )}
    </div>
  );
}
