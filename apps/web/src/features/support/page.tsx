/*
 * The app's Support page (PRD 140, part B1), at /account/support: every
 * conversation they've had with the team, newest first with its status,
 * one open beside the list (`/account/support/$conversationId`) to read
 * and reply to (a reply reopens a resolved one), a new one
 * (`/account/support/new`), and a search of the help (/docs pages and
 * published answers, `?q=`).
 *
 * Live: every `support.changed` and `support.typing` of theirs comes on
 * their own topic (`user:<id>`), which every stream hears, so a reply to
 * any of their conversations (one that reopens a resolved one too) reads
 * the list again, and that conversation: at once if it's open, else when
 * it next opens. A new reply, and a teammate starting to type, are said
 * aloud while one is open. Opening one with unread replies marks it read.
 * The bubble doesn't show here (surface.ts): this page is the chat. With
 * Chat in the app off, the page says so and nothing else.
 */
import {
  realtimeTopic,
  type SupportCustomerStatus,
  type SupportMyConversation,
  type SupportMyConversations,
  type SupportRatingScore,
  type SupportThread,
  type SupportWidget,
  supportLimits,
  supportNextOpen,
  supportOpenNow,
  supportRatingLabels,
  supportRatingScores,
  supportReplyTimeLabels,
  supportTeamLimits,
} from "@repo/contracts";
import {
  Avatar,
  Badge,
  Button,
  cn,
  EmptyState,
  InputGroup,
  Kbd,
  Textarea,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useMatch, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowUp,
  ChevronLeft,
  LifeBuoy,
  LoaderCircle,
  Mail,
  MessageSquarePlus,
  MessagesSquare,
  Search,
} from "lucide-react";
import {
  type ComponentProps,
  type FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { problemOf } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { useRealtime, useRealtimeEvent } from "../../lib/realtime";
import { refreshLive } from "../../lib/refresh-live";
import { sessionOptions } from "../auth/queries";
import { AppPage } from "../shell/app-shell";
import { AttachButton, MessageFiles, PendingFileList } from "./attachments";
import {
  type HelpLink,
  helpOptions,
  sendSupportMessage,
  sendSupportTyping,
  supportConversationKey,
  supportConversationOptions,
  supportConversationsKey,
  supportConversationsOptions,
  supportThreadsKey,
  useAfterSend,
  useOneOpenRefusal,
} from "./chat-queries";
import { attachmentsOf, usePendingFiles } from "./files";
import { clock, fullTime, shortTime, supportStatusWords } from "./format";
import { leftFrom, leftText, useMessageBox } from "./message-box";
import { useReplyNews } from "./news";
import { supportMeKey, supportMeOptions } from "./queries";
import { useRatingAsk } from "./rating";
import { ratingIcons } from "./rating-icons";
import { ReplyPushOffer, ReplySoundToggle } from "./reply-alerts";
import type { AppSupportSearch } from "./search";
import {
  arrange,
  awayText,
  EventLine,
  Linked,
  newestId,
  seenByTeamId,
  TypingBubble,
  typistOf,
  useHelpSuggestions,
  useMarkRead,
} from "./thread";
import { transcriptLabel, useTranscript } from "./transcript";
import { typingText, useTeamTyping } from "./typing";

const statusBadges = {
  open: "tint",
  waiting: "success",
  resolved: "neutral",
} as const satisfies Record<SupportCustomerStatus, string>;

/** Help results the search shows at a time. */
const helpShown = 6;

/* Live ------------------------------------------------------------------ */

/**
 * Their `support.changed` on their own topic reads the list again and marks
 * that conversation old: read again at once if it's open, and when it next
 * opens if not, so one opened from what's kept never lacks the reply. The
 * stream's `ready` does that for every one, the first too: anything sent
 * between the page's first reads and the stream opening is then there
 * (one more read, as the community's live updates pay). So does `reset`,
 * when it missed too much to catch up. A first read still on its way is
 * made again (refresh-live.ts). Their copy of the bubble's `me` is
 * only marked old: this page doesn't show it, and the sidebar keeps it
 * asked for, so it would be asked again on every change.
 */
function useLive(userId: string | null, on: boolean) {
  const client = useQueryClient();
  const refresh = useCallback(
    (keys: readonly (readonly unknown[])[]) => {
      for (const queryKey of keys) void refreshLive(client, { queryKey });
      void client.invalidateQueries({
        queryKey: supportMeKey(userId),
        refetchType: "none",
      });
    },
    [client, userId],
  );
  const everything = [
    supportConversationsKey(userId),
    supportThreadsKey(userId),
  ];
  useRealtime(on && !!userId);
  useRealtimeEvent("ready", () => refresh(everything));
  useRealtimeEvent("reset", () => refresh(everything));
  useRealtimeEvent("support.changed", ({ topic, data }) => {
    if (!userId || topic !== realtimeTopic.user(userId)) return;
    refresh([
      supportConversationsKey(userId),
      supportConversationKey(userId, data.conversationId),
    ]);
  });
}

/* The page -------------------------------------------------------------- */

/** Under the title: when the team replies, or that it's away and when it's back. */
function replyNote(widget: SupportWidget | undefined, now = Date.now()) {
  if (!widget) return "We answer here, and by email if you've gone.";
  if (!supportOpenNow(widget.hours, new Date(now)))
    return awayText(supportNextOpen(widget.hours, new Date(now)), now);
  return `${supportReplyTimeLabels[widget.replyTime]}, here and by email if you've gone.`;
}

export default function AppSupportPage() {
  const session = useQuery(sessionOptions);
  const userId = session.data?.user.id ?? null;
  const fresh = !!useMatch({
    from: "/protected/account/support/new",
    shouldThrow: false,
  });
  const openId = useMatch({
    from: "/protected/account/support/$conversationId",
    shouldThrow: false,
  })?.params.conversationId;
  const me = useQuery({ ...supportMeOptions(userId), enabled: !!userId });
  // Chat in the app off: the sidebar and ⌘K leave it out, and a bookmark
  // or an email's link finds it off.
  const off = me.data?.widget.appChat === false;
  const list = useQuery({
    ...supportConversationsOptions(userId),
    enabled: !!userId && !off,
  });
  const conversations = list.data?.conversations;
  useLive(userId, !off);
  const open = conversations?.find((each) => each.id === openId);
  // One open at a time (PRD 140 C): while it is, it's where they write.
  const openChat = conversations?.find((each) => each.status !== "resolved");
  const side = fresh || !!openId;
  if (off)
    return (
      <AppPage width="wide" title="Support">
        <div className="rounded-xl border border-(--fr-card-border) bg-card p-6 shadow-card">
          <EmptyState
            icon={<LifeBuoy />}
            title="Chat with the team is off"
            description="The team isn't taking messages here at the moment. Come back later."
          />
        </div>
      </AppPage>
    );
  return (
    <AppPage
      width="wide"
      title="Support"
      description={`Your conversations with the team. ${replyNote(me.data?.widget)}`}
      actions={
        openChat ? (
          openChat.id === openId ? undefined : (
            <Button asChild>
              <OpenChatLink id={openChat.id}>
                <MessagesSquare />
                Your open chat
              </OpenChatLink>
            </Button>
          )
        ) : (
          <Button asChild>
            <Link
              to="/account/support/new"
              search={(prev: AppSupportSearch) => prev}
            >
              <MessageSquarePlus />
              New conversation
            </Link>
          </Button>
        )
      }
    >
      <div className={cn(side && "max-lg:hidden")}>
        <HelpSearch />
      </div>
      <div className="grid h-[min(720px,calc(100dvh-12rem))] min-h-[440px] overflow-hidden rounded-xl border border-(--fr-card-border) bg-card shadow-card lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <section
          aria-label="Your conversations"
          className={cn(
            "flex min-h-0 min-w-0 flex-col border-(--fr-card-border) lg:border-r",
            side && "max-lg:hidden",
          )}
        >
          {list.data ? (
            <ConversationList
              conversations={list.data.conversations}
              openId={openId}
            />
          ) : list.isError ? (
            <div className="p-3">
              <QueryError error={list.error} retry={() => list.refetch()} />
            </div>
          ) : (
            <div className="p-3">
              <Loading />
            </div>
          )}
        </section>
        <section
          aria-label={
            fresh ? "New conversation" : open ? open.subject : "Conversation"
          }
          className={cn(
            "flex min-h-0 min-w-0 flex-col",
            !side && "max-lg:hidden",
          )}
        >
          {fresh && openChat ? (
            <OneOpen id={openChat.id} />
          ) : fresh ? (
            <NewConversation userId={userId} />
          ) : openId ? (
            <Conversation
              key={openId}
              userId={userId}
              id={openId}
              listed={open}
              openChatId={openChat?.id}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState
                icon={<MessagesSquare />}
                title={
                  conversations?.length
                    ? "Pick a conversation"
                    : "No conversations yet"
                }
                description={
                  conversations?.length
                    ? "Read it and reply here, or start a new one."
                    : "Search the help above, or write to us: we answer here."
                }
                action={
                  <Button variant="secondary" asChild>
                    {openChat ? (
                      <OpenChatLink id={openChat.id}>
                        Go to your open chat
                      </OpenChatLink>
                    ) : (
                      <Link
                        to="/account/support/new"
                        search={(prev: AppSupportSearch) => prev}
                      >
                        New conversation
                      </Link>
                    )}
                  </Button>
                }
              />
            </div>
          )}
        </section>
      </div>
    </AppPage>
  );
}

/** To the chat they have open. */
function OpenChatLink({
  id,
  children,
  ...props
}: Omit<ComponentProps<typeof Link>, "to" | "params" | "search"> & {
  id: string;
}) {
  return (
    <Link
      {...props}
      to="/account/support/$conversationId"
      params={{ conversationId: id }}
      search={(prev: AppSupportSearch) => prev}
    >
      {children}
    </Link>
  );
}

/** A new conversation waits while one is open (PRD 140 C). */
function OneOpen({ id }: { id: string }) {
  return (
    <>
      <div className="flex h-12.75 shrink-0 items-center border-(--fr-card-border) border-b px-2">
        <BackLink />
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          icon={<MessagesSquare />}
          title="You have a chat open"
          description="Write there. You can start a new one once it's resolved."
          action={
            <Button variant="secondary" asChild>
              <OpenChatLink id={id}>Go to your open chat</OpenChatLink>
            </Button>
          }
        />
      </div>
    </>
  );
}

/* The list -------------------------------------------------------------- */

function ConversationList({
  conversations,
  openId,
}: {
  conversations: SupportMyConversations["conversations"];
  openId: string | undefined;
}) {
  if (!conversations.length)
    return (
      <p className="p-4 text-muted-foreground">
        Your conversations with the team show here.
      </p>
    );
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
      {conversations.map((each) => (
        <li key={each.id}>
          <ConversationRow item={each} selected={each.id === openId} />
        </li>
      ))}
    </ul>
  );
}

function ConversationRow({
  item,
  selected,
}: {
  item: SupportMyConversation;
  selected: boolean;
}) {
  const unread = item.unread > 0;
  return (
    <Link
      to="/account/support/$conversationId"
      params={{ conversationId: item.id }}
      search={(prev: AppSupportSearch) => prev}
      aria-current={selected ? "page" : undefined}
      data-unread={unread || undefined}
      className={cn(
        "grid gap-1 rounded-lg px-3 py-2.5 no-underline outline-none transition-colors duration-(--duration-fast) hover:bg-muted hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-tint-dimmed hover:bg-tint-dimmed",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        {unread && (
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-tint" />
        )}
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-foreground",
            unread ? "font-[600]" : "font-[500]",
          )}
        >
          {item.subject}
        </span>
        <time
          dateTime={item.lastMessageAt}
          title={fullTime(item.lastMessageAt)}
          className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
        >
          {shortTime(item.lastMessageAt)}
        </time>
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-[12px]",
            unread ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {item.preview}
        </span>
        <Badge variant={statusBadges[item.status]} className="text-[11px]">
          {supportStatusWords[item.status]}
        </Badge>
      </span>
      {unread && (
        <span className="sr-only">
          {item.unread === 1
            ? "1 unread reply"
            : `${item.unread} unread replies`}
        </span>
      )}
    </Link>
  );
}

/* The help -------------------------------------------------------------- */

function HelpSearch() {
  const id = useId();
  const navigate = useNavigate();
  const { q = "" } = useSearch({ strict: false }) as AppSupportSearch;
  const words = q.trim();
  const [text, setText] = useState(q);
  /** What this box last put in the address. */
  const wrote = useRef<string | null>(null);
  // The address leads: a link here (the sidebar's, ⌘K's, back) sets the
  // box, while what this box wrote leaves anything typed since.
  useEffect(() => {
    if (q === wrote.current) return;
    wrote.current = null;
    setText(q);
  }, [q]);
  // What's typed goes in the address once they pause, without a history
  // entry for each word.
  useEffect(() => {
    const next = text.trim();
    if (next === words) return;
    const timer = window.setTimeout(() => {
      wrote.current = next;
      void navigate({
        to: ".",
        search: (prev: AppSupportSearch) => ({ ...prev, q: next || undefined }),
        replace: true,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [text, words, navigate]);
  const asked = words.length >= 2;
  const help = useQuery({ ...helpOptions(words, helpShown), enabled: asked });
  const links = help.data ?? [];
  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-2">
      <h2 id={`${id}-title`} className="sr-only">
        Search the help
      </h2>
      <search>
        <form onSubmit={(event) => event.preventDefault()}>
          <label htmlFor={id} className="sr-only">
            Search the help
          </label>
          <InputGroup
            id={id}
            type="search"
            inputSize="lg"
            leading={<Search />}
            placeholder="Search the help: docs and answers"
            value={text}
            maxLength={100}
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
          />
        </form>
      </search>
      {asked &&
        (help.isPending ? (
          <p className="px-1 text-muted-foreground">Searching the help…</p>
        ) : links.length > 0 ? (
          <HelpResults links={links} />
        ) : (
          <p className="px-1 text-muted-foreground">
            Nothing in the help matches “{words}”.{" "}
            <Link
              to="/account/support/new"
              search={(prev: AppSupportSearch) => prev}
              className="text-tint"
            >
              Ask the team
            </Link>
          </p>
        ))}
    </section>
  );
}

function HelpResults({ links }: { links: readonly HelpLink[] }) {
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {links.map((link) => (
        <li key={link.key} className="min-w-0">
          <a
            href={link.href}
            className="grid gap-0.5 rounded-lg border border-(--fr-card-border) bg-card px-3 py-2.5 no-underline shadow-card outline-none transition-colors hover:border-tint/50 hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Badge variant="label" className="uppercase tracking-[0.04em]">
                {link.kind === "answers" ? "Answer" : "Docs"}
              </Badge>
              <span className="min-w-0 truncate font-[550] text-foreground">
                {link.title}
              </span>
            </span>
            {link.text && (
              <span className="line-clamp-2 text-[12px] text-muted-foreground">
                {link.text}
              </span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}

/* A conversation -------------------------------------------------------- */

function BackLink() {
  return (
    <Button variant="ghost" size="icon" className="lg:hidden" asChild>
      <Link
        to="/account/support"
        search={(prev: AppSupportSearch) => prev}
        aria-label="All conversations"
      >
        <ChevronLeft />
      </Link>
    </Button>
  );
}

function Conversation({
  userId,
  id,
  listed,
  openChatId,
}: {
  userId: string | null;
  id: string;
  /** Its row in the list, for the subject. */
  listed: SupportMyConversation | undefined;
  /** The one they have open, if they do. */
  openChatId: string | undefined;
}) {
  const query = useQuery({
    ...supportConversationOptions(userId, id),
    enabled: !!userId,
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
  });
  // A failed refetch in the background keeps what's shown.
  if (query.data)
    return (
      <Thread
        userId={userId}
        thread={query.data}
        subject={listed?.subject}
        openChatId={openChatId}
      />
    );
  if (query.isError)
    return (
      <>
        <div className="flex h-12.75 shrink-0 items-center border-(--fr-card-border) border-b px-2">
          <BackLink />
        </div>
        <div className="flex flex-1 items-center justify-center p-6">
          {query.error instanceof ApiError && query.error.status === 404 ? (
            <EmptyState
              icon={<LifeBuoy />}
              title="No such conversation"
              description="It isn't one of yours, or the link is wrong."
              action={
                <Button variant="secondary" asChild>
                  <Link
                    to="/account/support"
                    search={(prev: AppSupportSearch) => prev}
                  >
                    All conversations
                  </Link>
                </Button>
              }
            />
          ) : (
            <QueryError error={query.error} retry={() => query.refetch()} />
          )}
        </div>
      </>
    );
  return (
    <div className="p-3">
      <Loading />
    </div>
  );
}

/**
 * Now, moved on at each local midnight: the day lines ("Today",
 * "Yesterday") are all that read it here.
 */
function useToday() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      midnight.getTime() - now + 1_000,
    );
    return () => window.clearTimeout(timer);
  }, [now]);
  return now;
}

function Thread({
  userId,
  thread,
  subject,
  openChatId,
}: {
  userId: string | null;
  thread: SupportThread;
  subject: string | undefined;
  openChatId: string | undefined;
}) {
  // Resolved, with another one open: it's read here, and written there.
  const elsewhere =
    thread.status === "resolved" && openChatId && openChatId !== thread.id
      ? openChatId
      : null;
  const client = useQueryClient();
  const navigate = useNavigate();
  const now = useToday();
  const items = useMemo(
    () => arrange(thread.messages, now),
    [thread.messages, now],
  );
  // A reply email's "How did we do?" answer, for the conversation it
  // arrived on, then off the address (PRD 143).
  const { rate, rateFor } = useSearch({ strict: false }) as AppSupportSearch;
  const [picked] = useState(
    () =>
      rate &&
      (!rateFor || rateFor === thread.id) && { id: thread.id, score: rate },
  );
  useEffect(() => {
    if (rate || rateFor)
      void navigate({
        to: ".",
        search: (prev: AppSupportSearch) => ({
          ...prev,
          rate: undefined,
          rateFor: undefined,
        }),
        replace: true,
      });
  }, [rate, rateFor, navigate]);
  const seen = seenByTeamId(thread);
  const newest = newestId(thread);
  const typing = useTeamTyping(thread.id, newest);
  const saved = useAfterSend(userId);
  // Marked read while it's open with the team's replies unread, in view.
  useMarkRead(thread, {
    enabled: true,
    key: `${thread.id}:${newest ?? ""}`,
    onRead: (conversationId) => {
      client.setQueryData<SupportThread>(
        supportConversationKey(userId, conversationId),
        (current) => (current ? { ...current, unread: 0 } : current),
      );
      client.setQueryData<SupportMyConversations>(
        supportConversationsKey(userId),
        (current) =>
          current
            ? {
                conversations: current.conversations.map((each) =>
                  each.id === conversationId ? { ...each, unread: 0 } : each,
                ),
              }
            : current,
      );
      // The bubble's unread count, asked again where it shows.
      void client.invalidateQueries({
        queryKey: supportMeKey(userId),
        refetchType: "none",
      });
    },
  });
  // Said aloud: a reply that arrives (with its sound, unless muted), and a
  // teammate starting to type (once until something else is said).
  const [news, setNews] = useReplyNews(thread.messages, { chime: true });
  const typingLine = typing ? typingText(typing) : null;
  useEffect(() => {
    if (typingLine) setNews(typingLine);
  }, [typingLine, setNews]);

  // Kept at the newest message unless they've scrolled up to read.
  const scroller = useRef<HTMLElement>(null);
  const stick = useRef(true);
  const typingNow = !!typing;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new message, or "is typing…"
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [newest, typingNow]);

  const typist = typing ? typistOf(typing.name, thread.messages) : null;
  const title =
    subject ??
    thread.messages.find((message) => message.kind === "customer")?.body ??
    "Conversation";
  // Theirs emailed to their account's address (PRD 143, part B1).
  const transcript = useTranscript(thread.id);

  return (
    <>
      <header className="flex min-h-12.75 shrink-0 items-center gap-2 border-(--fr-card-border) border-b py-2 pr-3 pl-2 lg:pl-4">
        <BackLink />
        <h2 className="min-w-0 flex-1 truncate font-[550] text-[13px] text-foreground">
          {title}
        </h2>
        <Badge variant={statusBadges[thread.status]}>
          {supportStatusWords[thread.status]}
        </Badge>
        {thread.messages.length > 0 && (
          <button
            type="button"
            aria-label={transcriptLabel}
            title={transcriptLabel}
            aria-busy={transcript.sending || undefined}
            disabled={transcript.sending}
            onClick={transcript.send}
            className="inline-grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60 [&_svg]:size-4"
          >
            {transcript.sending ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Mail aria-hidden="true" />
            )}
          </button>
        )}
        <ReplySoundToggle className="inline-grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:text-foreground [&_svg]:size-4" />
      </header>
      <section
        ref={scroller}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region takes focus for the keyboard
        tabIndex={0}
        aria-label="Messages"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pt-3 pb-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-sm:px-3"
        onScroll={(event) => {
          const element = event.currentTarget;
          stick.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            80;
        }}
      >
        <div className="mt-auto" />
        <ol aria-label="Messages, oldest first" className="grid gap-2.5">
          {items.map((item) =>
            item.type === "day" ? (
              <li
                key={`day-${item.key}`}
                className="flex justify-center py-1 text-[11px] text-muted-foreground"
              >
                <span className="rounded-full bg-muted px-2 py-0.5 font-[550]">
                  {item.label}
                </span>
              </li>
            ) : item.type === "event" ? (
              <EventLine key={item.message.id} message={item.message} />
            ) : (
              <Fragment key={item.messages[0]?.id}>
                <MessageGroup
                  side={item.side}
                  author={item.author}
                  messages={item.messages}
                  seen={!!seen && item.messages.at(-1)?.id === seen}
                />
              </Fragment>
            ),
          )}
          {typing && (
            <TypingBubble
              who={typist ?? { name: "The team", image: null }}
              label={typingText(typing)}
              className="pr-10"
              faceClassName="size-7"
            />
          )}
        </ol>
        {thread.status === "resolved" && (
          <>
            {!elsewhere && (
              <p className="pt-3 text-center text-[12px] text-muted-foreground">
                This conversation is resolved. Write again to reopen it.
              </p>
            )}
            <RatingAsk
              key={thread.id}
              userId={userId}
              thread={thread}
              picked={
                picked && picked.id === thread.id ? picked.score : undefined
              }
            />
          </>
        )}
        {(transcript.sent || transcript.problem) && (
          <p
            role={transcript.problem ? "alert" : "status"}
            data-transcript=""
            className="pt-3 text-center text-[12px] text-muted-foreground"
          >
            {transcript.sent
              ? `We've emailed this chat to ${transcript.sent}.`
              : transcript.problem}
          </p>
        )}
        <ReplyPushOffer className="support-push mt-3" />
      </section>
      {/* A live region rather than a status: the page's own status is the
          one it means. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {news}
      </p>
      {elsewhere ? (
        <p className="shrink-0 border-(--fr-card-border) border-t p-4 text-center text-muted-foreground">
          This conversation is resolved, and you have another one open.{" "}
          <OpenChatLink
            id={elsewhere}
            className="font-[550] text-tint underline underline-offset-2"
          >
            Go to your open chat
          </OpenChatLink>
        </p>
      ) : (
        <PageComposer
          key={thread.id}
          userId={userId}
          draftKey={thread.id}
          label="Reply"
          placeholder="Write a reply…"
          onTyping={() => sendSupportTyping(thread.id)}
          onSend={async (body, attachments) => {
            const me = await sendSupportMessage({
              body,
              ...attachmentsOf(attachments),
              surface: "app",
              path: window.location.pathname.slice(0, 500),
              conversationId: thread.id,
            });
            stick.current = true;
            saved(me, thread.id);
          }}
        />
      )}
    </>
  );
}

/**
 * "How did we do?" under a resolved conversation that isn't rated (PRD
 * 143): the panel's ask (rating.tsx) in the page's own look.
 */
function RatingAsk({
  userId,
  thread,
  picked,
}: {
  userId: string | null;
  thread: SupportThread;
  picked: SupportRatingScore | undefined;
}) {
  const titleId = useId();
  const commentId = useId();
  const ask = useRatingAsk(thread, userId, picked);
  if (ask.sent)
    return (
      <p role="status" className="pt-3 text-center text-[13px]">
        Thanks for telling us.
      </p>
    );
  if (thread.rating) return null;
  return (
    <form
      aria-labelledby={titleId}
      onSubmit={ask.submit}
      className="mx-auto mt-3 grid w-full max-w-sm gap-2 rounded-xl border border-(--fr-card-border) bg-panel p-3"
    >
      <p id={titleId} className="text-center font-medium text-[13px]">
        How did we do?
      </p>
      <div className="grid grid-cols-3 gap-2">
        {supportRatingScores.map((each) => {
          const Icon = ratingIcons[each];
          return (
            <Button
              key={each}
              type="button"
              variant="outline"
              aria-pressed={ask.score === each}
              className="h-auto flex-col gap-1 py-2 aria-pressed:border-tint aria-pressed:text-tint [&_svg]:size-5"
              onClick={() => ask.setScore(each)}
            >
              <Icon aria-hidden="true" />
              {supportRatingLabels[each]}
            </Button>
          );
        })}
      </div>
      {ask.score && (
        <>
          <label
            htmlFor={commentId}
            className="text-[12px] text-muted-foreground"
          >
            Anything to add? (optional)
          </label>
          <Textarea
            id={commentId}
            rows={3}
            maxLength={supportTeamLimits.ratingComment}
            value={ask.comment}
            onChange={(event) => ask.setComment(event.target.value)}
          />
        </>
      )}
      {ask.problem && (
        <p role="alert" className="text-[12px] text-destructive">
          {ask.problem}
        </p>
      )}
      <Button
        type="submit"
        disabled={!ask.score || ask.pending}
        className="justify-self-end"
      >
        {ask.pending ? "Sending…" : "Send"}
      </Button>
    </form>
  );
}

function MessageGroup({
  side,
  author,
  messages,
  seen,
}: {
  side: "customer" | "team";
  author: SupportThread["messages"][number]["author"];
  messages: SupportThread["messages"];
  seen: boolean;
}) {
  const mine = side === "customer";
  const who = mine ? "You" : (author?.name ?? "The team");
  const last = messages.at(-1);
  return (
    <li
      className={cn(
        "flex items-end gap-2",
        mine ? "flex-row-reverse pl-10 max-sm:pl-6" : "pr-10 max-sm:pr-6",
      )}
    >
      {!mine && (
        <Avatar
          name={who}
          src={author?.image}
          size="md"
          className="size-7 text-[10px]"
        />
      )}
      <div
        className={cn(
          "grid min-w-0 max-w-[min(36rem,100%)] gap-0.5",
          mine ? "justify-items-end" : "justify-items-start",
        )}
      >
        {messages.map((message, index) => (
          <Fragment key={message.id}>
            {message.body ? (
              <p
                className={cn(
                  "min-w-0 whitespace-pre-wrap break-words rounded-2xl px-3 py-2 leading-[1.55] [overflow-wrap:anywhere] [&_a]:underline [&_a]:decoration-current/40 [&_a]:underline-offset-2",
                  mine ? "bg-tint text-white" : "bg-muted text-foreground",
                  index === messages.length - 1 &&
                    !message.attachments.length &&
                    (mine ? "rounded-br-md" : "rounded-bl-md"),
                )}
              >
                <span className="sr-only">{who}: </span>
                <Linked text={message.body} />
              </p>
            ) : (
              <span className="sr-only">{who}:</span>
            )}
            <MessageFiles files={message.attachments} />
          </Fragment>
        ))}
        {last && (
          <span className="px-1 text-[11px] text-muted-foreground">
            {mine ? null : `${who} · `}
            <time dateTime={last.createdAt} title={fullTime(last.createdAt)}>
              {clock(last.createdAt)}
            </time>
            {seen && <span className="text-foreground/70"> · Seen</span>}
          </span>
        )}
      </div>
    </li>
  );
}

/* A new conversation ---------------------------------------------------- */

function NewConversation({ userId }: { userId: string | null }) {
  const navigate = useNavigate();
  const saved = useAfterSend(userId);
  const me = useQuery({ ...supportMeOptions(userId), enabled: !!userId });
  const suggest = !!me.data?.widget.suggestions;
  const [words, setWords] = useState("");
  const links = useHelpSuggestions(words, suggest);
  return (
    <>
      <header className="flex min-h-12.75 shrink-0 items-center gap-2 border-(--fr-card-border) border-b py-2 pr-3 pl-2 lg:pl-4">
        <BackLink />
        <h2 className="min-w-0 flex-1 truncate font-[550] text-[13px] text-foreground">
          New conversation
        </h2>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 max-sm:px-3">
        <p className="mt-auto text-muted-foreground">
          Tell us what you need. We answer here, and by email if you've gone.
        </p>
        {links.length > 0 && (
          <section aria-labelledby="support-new-help" className="grid gap-1.5">
            <h3
              id="support-new-help"
              className="font-[550] text-[12px] text-muted-foreground"
            >
              These may answer it
            </h3>
            <HelpResults links={links} />
          </section>
        )}
      </div>
      <PageComposer
        userId={userId}
        draftKey="new"
        label="Your message"
        placeholder="What can we help with?"
        autoFocus
        onWords={suggest ? setWords : undefined}
        onSend={async (body, attachments) => {
          const next = await sendSupportMessage({
            body,
            ...attachmentsOf(attachments),
            surface: "app",
            path: window.location.pathname.slice(0, 500),
            fresh: true,
          });
          const thread = saved(next);
          if (thread)
            void navigate({
              to: "/account/support/$conversationId",
              params: { conversationId: thread.id },
              search: (prev: AppSupportSearch) => prev,
            });
        }}
      />
    </>
  );
}

/* The composer ---------------------------------------------------------- */

function PageComposer({
  userId,
  draftKey,
  label,
  placeholder,
  autoFocus = false,
  onSend,
  onTyping,
  onWords,
}: {
  userId: string | null;
  /** The conversation's id, or "new". */
  draftKey: string;
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  /** The words, and the files uploaded for them. */
  onSend: (body: string, attachments: string[]) => Promise<unknown>;
  /** Says they're typing (throttled); none for a new conversation. */
  onTyping?: () => void;
  /** What's typed, once they pause, for help suggestions. */
  onWords?: (words: string) => void;
}) {
  const id = useId();
  const message = useMessageBox({
    draftKey: `page:${draftKey}`,
    onWords,
    onTyping,
    maxHeight: 200,
  });
  const { box, text, left } = message;
  const files = usePendingFiles(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Refused for another open chat: the list's asked again, which shows it.
  const refused = useOneOpenRefusal(userId);
  const send = async () => {
    const body = text.trim();
    if (!files.sendable(body) || sending) return;
    setSending(true);
    setProblem(null);
    const ids = files.ids;
    try {
      await onSend(body, ids);
      message.sent(body);
      files.sent(ids);
    } catch (failure) {
      refused(failure);
      setProblem(problemOf(failure));
    } finally {
      setSending(false);
    }
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };
  return (
    <form
      onSubmit={onSubmit}
      aria-label={label}
      className="shrink-0 border-(--fr-card-border) border-t p-3 max-sm:p-2"
    >
      {problem && (
        <p role="alert" className="px-1 pb-1.5 text-destructive">
          Not sent: {problem}
        </p>
      )}
      <PendingFileList pending={files} />
      <div className="flex items-end gap-2 rounded-xl border border-(--fr-card-border) bg-panel p-1.5 focus-within:border-tint/60">
        <AttachButton pending={files} disabled={sending} />
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <Textarea
          id={id}
          ref={box}
          rows={1}
          value={text}
          autoFocus={autoFocus}
          maxLength={supportLimits.body}
          placeholder={placeholder}
          enterKeyHint={message.enterKeyHint}
          aria-describedby={
            left <= leftFrom
              ? `${id}-left`
              : message.touch
                ? undefined
                : `${id}-keys`
          }
          className="max-h-50 min-h-9 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          onChange={(event) => {
            message.change(event.target.value);
            if (problem) setProblem(null);
          }}
          onKeyDown={(event) => {
            if (message.sends(event)) void send();
          }}
          onPaste={(event) => files.paste(event, sending)}
        />
        <Button
          type="submit"
          size="icon"
          aria-label="Send"
          loading={sending}
          disabled={!files.sendable(text) || sending}
        >
          <ArrowUp />
        </Button>
      </div>
      {left <= leftFrom ? (
        <p
          id={`${id}-left`}
          className="px-1 pt-1 text-[11px] text-muted-foreground tabular-nums"
        >
          {leftText(left)}
        </p>
      ) : message.touch ? null : (
        <p
          id={`${id}-keys`}
          className="flex items-center gap-1 px-1 pt-1 text-[11px] text-muted-foreground max-sm:sr-only"
        >
          <Kbd>↵</Kbd> sends, <Kbd>Shift</Kbd>
          <Kbd>↵</Kbd> starts a new line
        </p>
      )}
    </form>
  );
}
