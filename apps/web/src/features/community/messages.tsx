/*
 * Direct messages (PRD 118, part A), at the community's `/messages`: the
 * inbox, newest first with unread counts, with New message to find a member
 * by name and start one, and a conversation with one other member. Only the two of them read it; moderators see a message, with the
 * few around it, only when one of them reports it. Each person can remove
 * what they sent and block the other, who isn't told. New messages arrive
 * over the real-time channel (live.tsx); an open conversation is marked
 * read as they come in. A read-only account sees counts, not words.
 */
import {
  type CommunityReportInput,
  communityHref,
  type DirectConversation,
  type DirectMessage,
  type DirectPerson,
  directMessageLimits,
} from "@repo/contracts";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { Search, SquarePen } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ApiError } from "../../lib/auth-client";
import { SiteLink } from "../site/kit/editable";
import { AuthorName, Avatar, ConfirmButton, When } from "./body";
import { useViewer } from "./message-button";
import {
  blockMember,
  type ConversationPages,
  conversationKey,
  conversationOptions,
  inboxOptions,
  messageSettingsOptions,
  messagesKey,
  readConversation,
  recipientsOptions,
  refreshInbox,
  removeMessage,
  reportMessage,
  sendMessage,
  startConversation,
  unblockMember,
  withMessage,
  withRemoved,
} from "./message-queries";
import { ReportButton } from "./moderation";
import { problemOf } from "./queries";

function Crumbs({ base, name }: { base: string; name?: string }) {
  return (
    <nav className="cm-crumbs" aria-label="Breadcrumb">
      <SiteLink href={communityHref.home(base)}>Community</SiteLink>
      <span aria-hidden="true">/</span>
      {name ? (
        <>
          <SiteLink href={communityHref.messages(base)}>Messages</SiteLink>
          <span aria-hidden="true">/</span>
          <span>{name}</span>
        </>
      ) : (
        <span>Messages</span>
      )}
    </nav>
  );
}

/* The inbox ------------------------------------------------------------- */

function lastLine(last: DirectMessage | null, me: string | null) {
  if (!last) return "No messages yet";
  if (last.removed) return "Message removed";
  return last.senderId === me ? `You: ${last.body}` : last.body;
}

/** "?new=1": the inbox with its new-message picker open, so it can be linked to. */
const pickerOpen = (searchStr: string) =>
  new URLSearchParams(searchStr).has("new");

/**
 * The new-message picker: type part of a member's name, pick them, and the
 * conversation opens (started if need be). The server offers only members
 * this member may message now, by name and photo, and says why when they
 * can't write to anyone.
 */
function NewMessage({ base, onClose }: { base: string; onClose: () => void }) {
  const id = useId();
  const router = useRouter();
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  // A search when typing pauses, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const found = useQuery(recipientsOptions(term));
  const start = useMutation({
    mutationFn: (userId: string) => startConversation(userId),
    onSuccess: ({ id: conversationId }) => {
      void client.invalidateQueries({ queryKey: messagesKey });
      void router.navigate({
        href: communityHref.conversation(base, conversationId),
      });
    },
  });
  const typed = text.trim();
  const tooShort = typed.length < directMessageLimits.searchMin;
  const current = !tooShort && term === typed ? found.data : undefined;
  const people = current?.people ?? [];
  const status = tooShort
    ? `Type at least ${directMessageLimits.searchMin} letters of their name.`
    : found.isError && term === typed
      ? problemOf(found.error)
      : !current
        ? "Searching…"
        : current.cannotSend
          ? current.cannotSend
          : people.length === 0
            ? "Nobody you can message has that name. Members show here once they've made a profile or posted in the community, and only if they take messages from you."
            : people.length === 1
              ? "1 member"
              : `${people.length} members`;
  return (
    <section className="cm-card cm-new-message" aria-labelledby={`${id}-title`}>
      <div className="cm-new-message-head">
        <h2 id={`${id}-title`} className="cm-strong">
          New message
        </h2>
        <button type="button" className="cm-action" onClick={onClose}>
          Cancel
        </button>
      </div>
      <div className="cm-field">
        <label htmlFor={`${id}-to`}>To</label>
        <div className="cm-search">
          <Search size={16} aria-hidden="true" className="cm-search-icon" />
          <input
            id={`${id}-to`}
            type="search"
            className="cm-input"
            value={text}
            maxLength={directMessageLimits.searchMax}
            placeholder="A member's name"
            autoComplete="off"
            aria-describedby={`${id}-status`}
            // biome-ignore lint/a11y/noAutofocus: the picker opens to search
            autoFocus
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
            }}
          />
        </div>
      </div>
      <p id={`${id}-status`} className="cm-muted cm-small" role="status">
        {status}
      </p>
      {people.length > 0 && (
        <ul
          className="cm-people cm-recipients"
          aria-label="Members you can message"
        >
          {people.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                aria-label={`Message ${person.name}`}
                disabled={start.isPending}
                onClick={() => start.mutate(person.id)}
              >
                <Avatar author={person} size={32} />
                <span>{person.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {start.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(start.error)}
        </p>
      )}
    </section>
  );
}

export function InboxView({ base }: { base: string }) {
  const viewer = useViewer();
  const router = useRouter();
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const picking = pickerOpen(searchStr);
  const newMessage = useRef<HTMLButtonElement>(null);
  const inbox = useQuery(inboxOptions);
  if (inbox.isPending)
    return (
      <div className="cm-thread">
        <Crumbs base={base} />
        <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
          <span className="cm-sr">Loading your messages</span>
        </div>
      </div>
    );
  if (inbox.isError)
    return (
      <div className="cm-thread">
        <Crumbs base={base} />
        <div className="cm-empty" role="alert">
          <p>{problemOf(inbox.error)}</p>
        </div>
      </div>
    );
  const { conversations, readOnly } = inbox.data;
  // The demo account reads, and can't start anything.
  const canStart = !readOnly && !viewer.readOnly;
  // Opening and closing the picker replace the address rather than add to
  // history, so Back leaves the inbox instead of reopening it.
  const setPicking = (open: boolean) =>
    void router.navigate({
      href: open
        ? communityHref.newMessage(base)
        : communityHref.messages(base),
      replace: true,
    });
  const closePicker = () => {
    // Focus goes back to the button that opened it, not the page.
    newMessage.current?.focus();
    setPicking(false);
  };
  return (
    <div className="cm-thread">
      <Crumbs base={base} />
      <header className="cm-space-head">
        <div className="cm-inbox-head">
          <h1 className="cm-space-title">Messages</h1>
          {canStart && (
            <button
              ref={newMessage}
              type="button"
              className="site-btn"
              data-variant="dark"
              aria-expanded={picking}
              onClick={() => setPicking(!picking)}
            >
              <SquarePen size={16} aria-hidden="true" />
              New message
            </button>
          )}
        </div>
        <p className="cm-muted cm-small">
          Conversations with other members. Only the two of you read them;
          moderators see a message only if one of you reports it. Who can
          message you is in{" "}
          <SiteLink
            href={communityHref.settings(base)}
            className="cm-text-link"
          >
            your settings
          </SiteLink>
          .
        </p>
      </header>
      {readOnly && (
        <p className="cm-note">
          This account sees how many messages there are, not what they say, and
          can't send any.
        </p>
      )}
      {canStart && picking && <NewMessage base={base} onClose={closePicker} />}
      {conversations.length === 0 ? (
        <div className="cm-empty">
          {canStart ? (
            <p>
              No messages yet. To start a conversation, choose{" "}
              <span className="cm-strong">New message</span> and type the name
              of the member you want to write to. You can also use Message on a
              member's card in Members, or on their profile.
            </p>
          ) : (
            <p>No messages yet.</p>
          )}
          <SiteLink
            href={communityHref.members(base)}
            className="cm-link-button"
          >
            Find members
          </SiteLink>
        </div>
      ) : (
        <ul className="cm-list cm-inbox">
          {conversations.map((each) => (
            <li key={each.id}>
              <SiteLink
                href={communityHref.conversation(base, each.id)}
                className="cm-card cm-inbox-item"
                data-unread={each.unread > 0 || undefined}
              >
                <Avatar author={each.other} size={40} />
                <span className="cm-inbox-text">
                  <span className="cm-strong">{each.other.name}</span>
                  <span className="cm-inbox-last">
                    {lastLine(each.last, viewer.id)}
                  </span>
                </span>
                <span className="cm-inbox-side">
                  {each.lastMessageAt && <When at={each.lastMessageAt} />}
                  {each.unread > 0 && (
                    <span className="cm-count">
                      {each.unread}
                      <span className="cm-sr"> unread</span>
                    </span>
                  )}
                </span>
              </SiteLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* A conversation -------------------------------------------------------- */

function BlockButton({
  conversationId,
  other,
  blocked,
}: {
  conversationId: string;
  other: DirectPerson;
  blocked: boolean;
}) {
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: () =>
      blocked ? unblockMember(other.id) : blockMember(other.id),
    onSuccess: () => {
      void client.invalidateQueries({
        queryKey: conversationKey(conversationId),
      });
      void client.invalidateQueries({
        queryKey: messageSettingsOptions.queryKey,
      });
      refreshInbox(client);
    },
  });
  return (
    <>
      {blocked ? (
        <button
          type="button"
          className="cm-action"
          disabled={change.isPending}
          onClick={() => change.mutate()}
        >
          Unblock
        </button>
      ) : (
        <ConfirmButton
          label="Block"
          question={`Block ${other.name}? Their messages stop reaching you, and they aren't told.`}
          disabled={change.isPending}
          onConfirm={() => change.mutate()}
        />
      )}
      {change.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(change.error)}
        </p>
      )}
    </>
  );
}

function Bubble({
  message,
  mine,
  conversation,
}: {
  message: DirectMessage;
  mine: boolean;
  conversation: DirectConversation;
}) {
  const client = useQueryClient();
  const takeDown = useMutation({
    mutationFn: () => removeMessage(conversation.id, message.id),
    onSuccess: () => {
      client.setQueryData<ConversationPages>(
        conversationKey(conversation.id),
        (pages) => withRemoved(pages, message.id),
      );
      refreshInbox(client);
    },
  });
  return (
    <li
      className="cm-bubble"
      data-mine={mine || undefined}
      data-removed={message.removed || undefined}
    >
      <p className="cm-bubble-body">
        {message.removed ? (
          <span className="cm-muted">Message removed</span>
        ) : (
          message.body
        )}
      </p>
      <span className="cm-bubble-meta">
        <span className="cm-sr">
          {mine ? "You, " : `${conversation.other.name}, `}
        </span>
        <When at={message.createdAt} />
        {message.removed || conversation.readOnly ? null : mine ? (
          <ConfirmButton
            label="Remove"
            question="Remove it for both of you?"
            disabled={takeDown.isPending}
            onConfirm={() => takeDown.mutate()}
          />
        ) : (
          <ReportButton
            send={(input: CommunityReportInput) =>
              reportMessage(conversation.id, message.id, input)
            }
            told="The community's moderators see this message and the few around it, nothing else you've written."
          />
        )}
      </span>
      {takeDown.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(takeDown.error)}
        </p>
      )}
    </li>
  );
}

function MessageBox({ conversation }: { conversation: DirectConversation }) {
  const id = useId();
  const client = useQueryClient();
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: (body: string) => sendMessage(conversation.id, body),
    onSuccess: (message, body) => {
      // Clear only what was sent: anything typed while it sent stays.
      setText((current) => (current.trim() === body ? "" : current));
      client.setQueryData<ConversationPages>(
        conversationKey(conversation.id),
        (pages) => withMessage(pages, message),
      );
      refreshInbox(client);
    },
  });
  if (!conversation.canSend)
    return (
      <p className="cm-note" role="status">
        {conversation.cannotSend ?? "You can't send messages here."}
      </p>
    );
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const body = text.trim();
    if (body && !send.isPending) send.mutate(body);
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
    <form className="cm-message-box" onSubmit={submit}>
      <label htmlFor={id} className="cm-sr">
        Message {conversation.other.name}
      </label>
      <textarea
        id={id}
        className="cm-input cm-textarea"
        rows={2}
        value={text}
        maxLength={directMessageLimits.body}
        placeholder={`Message ${conversation.other.name}`}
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
      {send.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(send.error)}
        </p>
      )}
    </form>
  );
}

/**
 * Marks the conversation read when the other person's latest message is
 * one it hasn't marked yet, while the tab is in view.
 */
function useMarkRead(
  conversation: DirectConversation | undefined,
  latest?: DirectMessage,
) {
  const client = useQueryClient();
  const marked = useRef<string | null>(null);
  const read = useMutation({
    mutationFn: (id: string) => readConversation(id),
    onSuccess: () => refreshInbox(client),
  });
  const { mutate } = read;
  const id = conversation?.id;
  const skip = !conversation || conversation.readOnly;
  const latestId = latest?.id ?? null;
  useEffect(() => {
    if (skip || !id || !latestId) return;
    const check = () => {
      if (document.visibilityState !== "visible" || marked.current === latestId)
        return;
      marked.current = latestId;
      mutate(id);
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [id, latestId, skip, mutate]);
}

export function ConversationView({
  base,
  conversationId,
}: {
  base: string;
  conversationId: string;
}) {
  const viewer = useViewer();
  const pages = useInfiniteQuery(conversationOptions(conversationId));
  const list = useRef<HTMLOListElement>(null);
  // Kept at the newest message unless the member has scrolled up to read.
  const stick = useRef(true);
  // Where the list was before older messages loaded above it.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const first = pages.data?.pages[0];
  const messages = pages.data
    ? [...pages.data.pages].reverse().flatMap((page) => page.messages)
    : [];
  const fromOther = messages.filter(
    (message) => message.senderId !== viewer.id && !message.removed,
  );
  useMarkRead(first, fromOther.at(-1));
  const newest = messages.at(-1)?.id;
  const loaded = pages.data?.pages.length ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new message or page
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    if (anchor.current) {
      element.scrollTop =
        element.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
    } else if (stick.current) element.scrollTop = element.scrollHeight;
  }, [newest, loaded]);
  if (pages.isPending)
    return (
      <div className="cm-thread">
        <Crumbs base={base} name="…" />
        <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
          <span className="cm-sr">Loading the conversation</span>
        </div>
      </div>
    );
  if (pages.isError || !first)
    return (
      <div className="cm-thread">
        <Crumbs base={base} />
        <div className="cm-empty" role="alert">
          <p>
            {pages.error instanceof ApiError && pages.error.status === 404
              ? "This conversation isn't here."
              : problemOf(pages.error)}
          </p>
          <SiteLink
            href={communityHref.messages(base)}
            className="cm-link-button"
          >
            Back to your messages
          </SiteLink>
        </div>
      </div>
    );
  const conversation = first;
  const { other } = conversation;
  return (
    <div className="cm-thread cm-conversation">
      <Crumbs base={base} name={other.name} />
      <header className="cm-chat-head">
        <Avatar author={other} size={44} />
        <h1 className="cm-space-title">
          <AuthorName author={other} />
        </h1>
        {!conversation.readOnly && (
          <span className="cm-actions-row cm-chat-tools">
            <BlockButton
              conversationId={conversation.id}
              other={other}
              blocked={conversation.blocked}
            />
          </span>
        )}
      </header>
      {conversation.readOnly && (
        <p className="cm-note">
          This account sees that messages are here, not what they say.
        </p>
      )}
      {conversation.blocked && (
        <p className="cm-note">
          You blocked {other.name}. Their new messages don't reach you; unblock
          them to see what they send from now on.
        </p>
      )}
      <section className="cm-chat" aria-label={`Messages with ${other.name}`}>
        {pages.hasNextPage && (
          <button
            type="button"
            className="cm-action cm-chat-older"
            disabled={pages.isFetchingNextPage}
            onClick={() => {
              const element = list.current;
              if (element)
                anchor.current = {
                  height: element.scrollHeight,
                  top: element.scrollTop,
                };
              void pages.fetchNextPage();
            }}
          >
            {pages.isFetchingNextPage ? "Loading…" : "Load older messages"}
          </button>
        )}
        {messages.length === 0 ? (
          <p className="cm-muted cm-small cm-chat-empty">
            No messages yet. Say hello.
          </p>
        ) : (
          <ol
            ref={list}
            className="cm-chat-list"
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
            }}
          >
            {messages.map((message) => (
              <Bubble
                key={message.id}
                message={message}
                mine={message.senderId === viewer.id}
                conversation={conversation}
              />
            ))}
          </ol>
        )}
      </section>
      <MessageBox conversation={conversation} />
    </div>
  );
}
