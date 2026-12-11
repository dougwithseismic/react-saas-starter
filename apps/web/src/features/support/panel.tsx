/*
 * The support bubble's panel (PRD 140), loaded the first time it opens:
 * the team's hello, the conversation (team replies with the teammate's
 * first name and face, events as small lines, links clickable, no HTML),
 * and the composer. A visitor who isn't signed in is asked, after their
 * first message, where the team can reply if they leave.
 *
 * Part B1: the admin's greeting, how soon the team usually replies and up
 * to three of their faces before the first message; outside office hours,
 * that the team is away and when it's back, in the visitor's own time, with
 * their email asked for along with the first message; /docs pages and
 * answers that may answer it while they type a first message; "Ana is
 * typing…" while a teammate writes; and "Seen" under their latest message
 * once the team has read it.
 *
 * A dialog: focus goes in when it opens and stays inside, Escape closes it
 * and gives focus back. Under 480px wide it fills the screen and the page
 * behind it stops scrolling; wider, it floats above the launcher and the
 * page scrolls as before. It's marked read while it's open, in view, and
 * the team has written something unread.
 */
import {
  type SupportMe,
  type SupportSurface,
  type SupportTeammate,
  type SupportThread,
  supportContactInputSchema,
  supportDefaultGreeting,
  supportLimits,
  supportNextOpen,
  supportOpenNow,
  supportReplyTimeLabels,
} from "@repo/contracts";
import { initials } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  ChevronLeft,
  History,
  LoaderCircle,
  Mail,
  X,
} from "lucide-react";
import {
  type FormEvent,
  Fragment,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { analytics } from "../../lib/analytics";
import { problemOf } from "../../lib/api";
import { openLayer } from "../../lib/layers";
import { useMediaQuery } from "../../lib/media-query";
import { wrapTab } from "../site/kit/focus";
import { useScrollLock } from "../site/scroll-lock";
import { AttachButton, MessageFiles, PendingFileList } from "./attachments";
import {
  type HelpLink,
  saveSupportContact,
  sendSupportMessage,
  sendSupportTyping,
  supportConversationKey,
  supportConversationOptions,
  useAfterSend,
  useOneOpenRefusal,
} from "./chat-queries";
import { ChatList } from "./chats";
import { attachmentsOf, usePendingFiles } from "./files";
import { clock } from "./format";
import { leftFrom, leftText, useMessageBox } from "./message-box";
import { AskForPerson } from "./person";
import { supportMeKey } from "./queries";
import { RatingAsk } from "./rating";
import { dropPickedRating } from "./rating-pick";
import { ReplyPushOffer, ReplySoundToggle } from "./reply-alerts";
import {
  hasLinkedChat,
  setSkippedEmail,
  setThreadHint,
  skippedEmail,
  takeLinkedChat,
} from "./state";
import {
  arrange,
  awayText,
  type Group,
  Linked,
  namesText,
  newestId,
  seenByTeamId,
  typistOf,
  useHelpSuggestions,
  useMarkRead,
  useNow,
} from "./thread";
import { transcriptLabel, useTranscript } from "./transcript";
import { type Typing, typingText, useTeamTyping } from "./typing";
import "./panel.css";

const phoneQuery = "(max-width: 479px)";

/**
 * What the panel shows (PRD 140 C): their chat, a new one once that's
 * resolved, the list of theirs, or an older one to read.
 */
/** A past chat's subject comes from the list; a reply email's link has none. */
type View = "chat" | "new" | "chats" | { past: string; subject?: string };
const noFaces: readonly SupportTeammate[] = [];
const focusable =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([tabindex="-1"]), [tabindex="0"]';

/* Words and times ------------------------------------------------------ */

const timeLabel = (iso: string, now: number) =>
  now - Date.parse(iso) < 60_000 ? "Just now" : clock(iso);

/* Faces ----------------------------------------------------------------- */

function Face({
  who,
  size = 28,
}: {
  who: Pick<SupportTeammate, "name" | "image"> | null;
  size?: number;
}) {
  const style = { width: size, height: size };
  if (who?.image)
    return (
      <img
        className="support-face"
        src={who.image}
        alt=""
        style={style}
        loading="lazy"
      />
    );
  return (
    <span className="support-face" style={style} aria-hidden="true">
      {who ? initials(who.name) : <TeamMark />}
    </span>
  );
}

function TeamMark() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <circle cx="5" cy="6" r="2.2" fill="currentColor" />
      <circle cx="11" cy="6" r="2.2" fill="currentColor" />
      <path
        d="M1.5 13c.4-2.2 1.8-3.4 3.5-3.4s3.1 1.2 3.5 3.4M7.5 13c.4-2.2 1.8-3.4 3.5-3.4s3.1 1.2 3.5 3.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* The panel ------------------------------------------------------------- */

export default function Panel({
  id,
  surface,
  userId,
  me,
  loading,
  failed,
  onRetry,
  open,
  onClose,
}: {
  id: string;
  surface: SupportSurface;
  userId: string | null;
  me: SupportMe | null;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  open: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const phone = useMediaQuery(phoneQuery);
  const now = useNow(open);
  useScrollLock(open && phone);
  // Escape closes it, unless something opened over it takes the key.
  useEffect(
    () => (open ? openLayer({ close: onClose, name: "support" }) : undefined),
    [open, onClose],
  );
  // Focus goes in: to the message box, or on a phone to the panel itself,
  // so the keyboard doesn't cover the conversation before it's read.
  useEffect(() => {
    if (!open) return;
    (phone ? box.current : input.current)?.focus({ preventScroll: true });
  }, [open, phone]);

  const signedIn = !!userId || !!me?.contact?.signedIn;
  const widget = me?.widget ?? null;
  const [view, setView] = useState<View>("chat");
  const stick = useRef(true);
  const go = (next: View) => {
    stick.current = true;
    setView(next);
  };
  // Closed, it opens on their chat again.
  useEffect(() => {
    if (!open) setView("chat");
  }, [open]);
  // Theirs that isn't resolved, else their latest: the server's pick.
  const current = me?.thread ?? null;
  const openNow = !!current && current.status !== "resolved";
  const listing = view === "chats";
  const past = typeof view === "object" ? view : null;
  const pastQuery = useQuery({
    ...supportConversationOptions(userId, past?.past ?? ""),
    enabled: !!past,
  });
  const composing = view === "chat" || view === "new";
  const thread: SupportThread | null =
    view === "chat" ? current : past ? (pastQuery.data ?? null) : null;
  // One of theirs that's open, though not the bubble's: written into by id.
  const pastOpen = !!past && !!thread && thread.status !== "resolved";
  // A chat of theirs opened meanwhile (the team reopened one): that's
  // where they write, not a new one.
  useEffect(() => {
    if (view === "new" && openNow) setView("chat");
  }, [view, openNow]);
  const messages = thread?.messages ?? [];
  const items = useMemo(() => arrange(messages, now), [messages, now]);
  // Theirs emailed to their account's address (PRD 143, part B1): never
  // a visitor's, whose address nobody checked.
  const transcript = useTranscript(thread?.id ?? null);
  const mailable =
    !listing &&
    !!thread &&
    messages.length > 0 &&
    signedIn &&
    !!me?.contact?.email;
  // Up to three of the team's faces: the server sends none when the admin
  // doesn't show them.
  const faces = widget?.team ?? noFaces;
  // Someone on the team has the admin open (PRD 141, part B): they're
  // here, whatever the office hours say.
  const here = widget?.here === true;
  // Outside office hours: away, and when they're back in this visitor's
  // own time. No office hours, always in. Worked out once a minute.
  const hours = widget?.hours;
  const minute = Math.floor(now / 60_000);
  const { away, back } = useMemo(() => {
    if (hours === undefined || here) return { away: false, back: null };
    const at = new Date(minute * 60_000);
    if (supportOpenNow(hours, at)) return { away: false, back: null };
    return { away: true, back: supportNextOpen(hours, at) };
  }, [hours, minute, here]);
  const seen = seenByTeamId(thread);
  const typing = useTeamTyping(thread?.id ?? null, newestId(thread));
  const typist = useMemo(
    () => typistOf(typing?.name ?? null, messages, widget?.team),
    [typing?.name, messages, widget?.team],
  );
  // Help that may answer a first message, as it's typed.
  const suggest = !!widget?.suggestions && composing && !thread;
  const [words, setWords] = useState("");
  const links = useHelpSuggestions(words, suggest);

  // Marked read while it's open, for each reply of the team's.
  const lastTeam = messages
    .filter((message) => message.kind === "team")
    .at(-1)?.id;
  useMarkRead(thread, {
    enabled: open,
    key: thread ? `${thread.id}:${lastTeam ?? thread.unread}` : null,
    onRead: (conversationId) => {
      client.setQueryData<SupportMe>(supportMeKey(userId), (cached) =>
        cached?.thread?.id === conversationId
          ? { ...cached, thread: { ...cached.thread, unread: 0 } }
          : cached,
      );
      client.setQueryData<SupportThread>(
        supportConversationKey(userId, conversationId),
        (cached) => (cached ? { ...cached, unread: 0 } : cached),
      );
    },
  });
  // A rating email's answer is for a resolved conversation: one that's
  // open again by now doesn't keep it for a later "How did we do?".
  // Not while the chat a reply email's link is about is still to show.
  const ratable = thread?.status === "resolved" && !thread.rating;
  const loadingPast = !!past && !pastQuery.data;
  useEffect(() => {
    if (me && !ratable && !loadingPast && !hasLinkedChat()) dropPickedRating();
  }, [me, ratable, loadingPast]);
  // A reply email's link opens the chat it's about (PRD 143, part B1): as
  // a past chat when it isn't the bubble's, which reads it and never
  // reopens it. After the effect above, which waits for it.
  useEffect(() => {
    if (!open || !me || !hasLinkedChat()) return;
    const linked = takeLinkedChat();
    if (!linked || linked === me.thread?.id) return;
    stick.current = true;
    setView({ past: linked });
  }, [open, me]);
  // A visitor is asked where to reply just after their first message, so
  // what comes later (the team's answer) arrives below it.
  const firstMine = messages.find((message) => message.kind === "customer")?.id;
  const asking = me && !signedIn && firstMine && !past ? me : null;

  // Messages that arrive while it's up slide in; the ones a chat opened
  // with don't. A chat that starts while it's up is new all through.
  const initial = useRef(new Map<string, Set<string>>());
  const shown = useRef<string | null>(null);
  const shownKey = listing ? "chats" : (thread?.id ?? "");
  if (me && !(past && !pastQuery.data)) {
    if (!initial.current.has(shownKey))
      initial.current.set(
        shownKey,
        new Set(
          shown.current === "" ? [] : messages.map((message) => message.id),
        ),
      );
    shown.current = shownKey;
  }
  const known = initial.current.get(shownKey);

  // Kept at the newest message unless they've scrolled up to read; the
  // list of chats starts at the top.
  const scroller = useRef<HTMLDivElement>(null);
  const newest = messages.at(-1)?.id;
  const typingNow = !!typing;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new message, the email ask, typing, help, opening, or another view
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (listing) element.scrollTop = 0;
    else if (open && stick.current) element.scrollTop = element.scrollHeight;
  }, [newest, open, me?.contact?.email, typingNow, links.length, listing]);
  useLayoutEffect(() => {
    if (open) stick.current = true;
  }, [open]);

  // Another view takes the focus: the message box, the chat they came
  // back from in the list, or the way back.
  const backButton = useRef<HTMLButtonElement>(null);
  const viewKey = typeof view === "object" ? view.past : view;
  const lastView = useRef(viewKey);
  useEffect(() => {
    const from = lastView.current;
    if (from === viewKey) return;
    lastView.current = viewKey;
    if (!open) return;
    const row = listing
      ? scroller.current?.querySelector<HTMLElement>(
          `[data-chat="${CSS.escape(from)}"]`,
        )
      : null;
    (composing
      ? phone
        ? box.current
        : input.current
      : (row ?? backButton.current)
    )?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [viewKey, open, composing, listing, phone]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab" && box.current)
      wrapTab(event, box.current, focusable);
  };

  return (
    <div
      ref={box}
      id={id}
      className={`support-ui support-panel${surface === "site" ? " site" : ""}`}
      data-surface={surface}
      data-state={open ? "open" : "closed"}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      inert={!open}
      onKeyDown={onKeyDown}
    >
      <header className="support-head">
        {view !== "chat" && (
          <button
            ref={backButton}
            type="button"
            className="support-close support-back"
            aria-label={past ? "Back to your chats" : "Back to the chat"}
            onClick={() => go(past ? "chats" : "chat")}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
        )}
        <div className="support-head-text">
          {composing && faces.length > 0 && (
            <div className="support-faces" aria-hidden="true">
              {faces.map((teammate) => (
                <Face key={teammate.id} who={teammate} size={32} />
              ))}
            </div>
          )}
          <h2 id={titleId} className="support-title">
            {listing ? "Your chats" : past ? "Your chat" : "Chat with us"}
          </h2>
          {listing ? (
            <p className="support-sub">
              One chat is open at a time. Start a new one once yours is
              resolved.
            </p>
          ) : past ? (
            <p className="support-sub" data-subject="">
              {past.subject ?? subjectOf(thread)}
            </p>
          ) : (
            <p
              className="support-sub"
              data-away={away || undefined}
              data-here={here || undefined}
            >
              {faces.length > 0 && (
                <span className="support-names">
                  {namesText(faces.map((teammate) => teammate.name))}
                </span>
              )}
              {here
                ? "We're here"
                : away
                  ? awayText(back, now)
                  : widget
                    ? supportReplyTimeLabels[widget.replyTime]
                    : "Ask us anything. We reply right here."}
            </p>
          )}
        </div>
        {composing && current && (
          <button
            type="button"
            className="support-close"
            aria-label="Your chats"
            title="Your chats"
            onClick={() => go("chats")}
          >
            <History aria-hidden="true" />
          </button>
        )}
        {mailable && (
          <button
            type="button"
            className="support-close"
            aria-label={transcriptLabel}
            title={transcriptLabel}
            aria-busy={transcript.sending || undefined}
            disabled={transcript.sending}
            onClick={transcript.send}
          >
            {transcript.sending ? (
              <LoaderCircle className="support-spin" aria-hidden="true" />
            ) : (
              <Mail aria-hidden="true" />
            )}
          </button>
        )}
        {signedIn && <ReplySoundToggle className="support-close" />}
        <button
          type="button"
          className="support-close"
          aria-label="Close chat"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <div
        ref={scroller}
        className="support-body"
        onScroll={(event) => {
          const element = event.currentTarget;
          stick.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            80;
        }}
      >
        {listing ? (
          <ChatList
            userId={userId}
            now={now}
            onPick={(chat) => {
              if (chat.id === current?.id) return go("chat");
              // Open, though the bubble had another: theirs is asked again.
              if (chat.status !== "resolved")
                void client.invalidateQueries({
                  queryKey: supportMeKey(userId),
                });
              go({ past: chat.id, subject: chat.subject });
            }}
          />
        ) : past && !pastQuery.data ? (
          pastQuery.isError ? (
            <div className="support-note" role="alert">
              We couldn't load this chat.{" "}
              <button
                type="button"
                className="support-link"
                onClick={() => void pastQuery.refetch()}
              >
                Try again
              </button>
            </div>
          ) : (
            <p className="support-note" role="status">
              <LoaderCircle className="support-spin" aria-hidden="true" />
              Loading the chat…
            </p>
          )
        ) : (
          <ol className="support-list" aria-label="Conversation">
            <li className="support-group" data-side="team">
              <Face who={faces[0] ?? null} />
              <div className="support-stack">
                <span className="support-who">
                  {faces[0]?.name ?? "The team"}
                </span>
                <p className="support-bubble support-greeting">
                  {widget?.greeting || supportDefaultGreeting}
                </p>
              </div>
            </li>
            {items.map((item) =>
              item.type === "day" ? (
                <li key={`day-${item.key}`} className="support-day">
                  <span>{item.label}</span>
                </li>
              ) : item.type === "event" ? (
                <li
                  key={item.message.id}
                  className="support-event"
                  data-new={known?.has(item.message.id) ? undefined : ""}
                >
                  {item.message.body}
                  <span className="support-sr">
                    , {timeLabel(item.message.createdAt, now)}
                  </span>
                </li>
              ) : (
                <Fragment key={item.messages[0]?.id}>
                  <MessageGroup
                    group={item}
                    now={now}
                    fresh={(messageId) => !known?.has(messageId)}
                    seen={!!seen && item.messages.at(-1)?.id === seen}
                  />
                  {asking &&
                    item.messages.some(
                      (message) => message.id === firstMine,
                    ) && (
                      <li className="support-ask-item">
                        <EmailAsk me={asking} userId={userId} />
                      </li>
                    )}
                </Fragment>
              ),
            )}
            {typing && <TypingItem typing={typing} who={typist} />}
          </ol>
        )}
        {mailable && (transcript.sent || transcript.problem) && (
          <p
            className="support-note"
            role={transcript.problem ? "alert" : "status"}
            data-transcript=""
          >
            {transcript.sent
              ? `We've emailed this chat to ${transcript.sent}.`
              : transcript.problem}
          </p>
        )}
        {composing && links.length > 0 && <Suggestions links={links} />}
        {!past && thread?.status === "resolved" && (
          <>
            <div className="support-note support-resolved">
              <span>This chat is resolved. Write again any time.</span>
              <button
                type="button"
                className="support-button"
                data-quiet=""
                onClick={() => go("new")}
              >
                Start a new chat
              </button>
            </div>
            <RatingAsk thread={thread} userId={userId} />
          </>
        )}
        {past && thread?.status === "resolved" && (
          <RatingAsk key={thread.id} thread={thread} userId={userId} />
        )}
        {!past && thread?.agentAnswering && thread.status !== "resolved" && (
          <AskForPerson userId={userId} />
        )}
        {signedIn && composing && thread && <ReplyPushOffer />}
        {composing && loading && !me && (
          <p className="support-note" role="status">
            <LoaderCircle className="support-spin" aria-hidden="true" />
            Loading your conversation…
          </p>
        )}
        {composing && failed && (
          <div className="support-note" role="alert">
            We couldn't load your conversation.{" "}
            <button type="button" className="support-link" onClick={onRetry}>
              Try again
            </button>
          </div>
        )}
      </div>
      {composing || pastOpen ? (
        <Composer
          surface={surface}
          userId={userId}
          conversationId={thread?.id ?? null}
          into={pastOpen ? thread.id : null}
          fresh={view === "new"}
          onRefused={() => go("chat")}
          askEmail={away && !signedIn && !thread && !me?.contact?.email}
          inputRef={input}
          onWords={suggest ? setWords : undefined}
          onSent={() => go("chat")}
        />
      ) : (
        <div className="support-compose support-chats-foot">
          <button
            type="button"
            className="support-button"
            onClick={() => go(openNow || !current ? "chat" : "new")}
          >
            {openNow ? "Back to your open chat" : "Start a new chat"}
          </button>
        </div>
      )}
    </div>
  );
}

function MessageGroup({
  group,
  now,
  fresh,
  seen = false,
}: {
  group: Group;
  now: number;
  fresh: (id: string) => boolean;
  /** The team has read up to its last message. */
  seen?: boolean;
}) {
  const last = group.messages.at(-1);
  const who =
    group.side === "customer" ? "You" : (group.author?.name ?? "The team");
  return (
    <li className="support-group" data-side={group.side}>
      {group.side === "team" && <Face who={group.author} />}
      <div className="support-stack">
        {group.side === "team" && <span className="support-who">{who}</span>}
        {group.messages.map((message) => (
          <Fragment key={message.id}>
            {message.body ? (
              <p
                className="support-bubble"
                data-new={fresh(message.id) ? "" : undefined}
              >
                {group.side === "customer" && (
                  <span className="support-sr">You: </span>
                )}
                <Linked text={message.body} />
              </p>
            ) : (
              group.side === "customer" && (
                <span className="support-sr">You:</span>
              )
            )}
            <MessageFiles files={message.attachments} />
          </Fragment>
        ))}
      </div>
      {last && (
        <span className="support-meta">
          <time dateTime={last.createdAt}>
            {timeLabel(last.createdAt, now)}
          </time>
          {seen && <span className="support-seen"> · Seen</span>}
        </span>
      )}
    </li>
  );
}

/** A teammate writing: their face, three dots, and "Ana is typing…". */
function TypingItem({
  typing,
  who,
}: {
  typing: Typing;
  who: Pick<SupportTeammate, "name" | "image"> | null;
}) {
  return (
    <li className="support-group support-typing" data-side="team">
      <Face who={who} />
      <div className="support-stack">
        <p className="support-bubble support-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </p>
      </div>
      <span className="support-meta">{typingText(typing)}</span>
    </li>
  );
}

/** /docs pages and answers that may answer a first message. */
function Suggestions({ links }: { links: readonly HelpLink[] }) {
  const titleId = useId();
  return (
    <section className="support-suggest" aria-labelledby={titleId}>
      <h3 id={titleId} className="support-suggest-title">
        These may answer it
      </h3>
      <ul className="support-suggest-list">
        {links.map((link) => (
          <li key={link.key}>
            <a
              className="support-suggest-link"
              href={link.href}
              target="_blank"
              rel="noopener"
            >
              <span className="support-suggest-kind">
                {link.kind === "answers" ? "Answer" : "Docs"}
              </span>
              <span className="support-suggest-name">{link.title}</span>
              {link.text && (
                <span className="support-suggest-text">{link.text}</span>
              )}
              <span className="support-sr"> (opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* Where to reply -------------------------------------------------------- */

/**
 * After a visitor's first message: where the team can reply if they
 * leave. Optional; "Not now" isn't asked again in this browser. What they
 * gave shows in its place, with a way to change it.
 */
function EmailAsk({ me, userId }: { me: SupportMe; userId: string | null }) {
  const client = useQueryClient();
  const titleId = useId();
  const emailId = useId();
  const nameId = useId();
  const [skipped, setSkipped] = useState(skippedEmail);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: saveSupportContact,
    onSuccess: (next) => {
      client.setQueryData(supportMeKey(userId), next);
      setEditing(false);
    },
    onError: (error) => setProblem(problemOf(error)),
  });
  const email = me.contact?.email;
  const name = me.contact?.name;
  if (email && !editing)
    return (
      <p className="support-told">
        {name ? `${name}, we'll` : "We'll"} email <strong>{email}</strong> if
        you've left when we reply.{" "}
        <button
          type="button"
          className="support-link"
          onClick={() => setEditing(true)}
        >
          Change
        </button>
      </p>
    );
  if (skipped && !editing)
    return (
      <p className="support-told">
        <button
          type="button"
          className="support-link"
          onClick={() => setEditing(true)}
        >
          Get our reply by email
        </button>
      </p>
    );
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = supportContactInputSchema.safeParse({
      email: String(form.get("email") ?? ""),
      name: String(form.get("name") ?? "").trim() || undefined,
    });
    if (!parsed.success) {
      setProblem("Enter an email address, like name@example.com.");
      return;
    }
    setProblem(null);
    save.mutate(parsed.data);
  };
  return (
    <form
      className="support-ask"
      aria-labelledby={titleId}
      onSubmit={submit}
      noValidate
    >
      <p id={titleId} className="support-ask-title">
        Where can we reply if you leave?
      </p>
      <p className="support-ask-text">
        We'll email you our reply if you're not here when it comes.
      </p>
      <label htmlFor={emailId} className="support-label">
        Email
      </label>
      <input
        id={emailId}
        name="email"
        type="email"
        className="support-field"
        inputMode="email"
        autoComplete="email"
        placeholder="you@example.com"
        maxLength={254}
        defaultValue={email ?? ""}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${emailId}-problem` : undefined}
      />
      <label htmlFor={nameId} className="support-label">
        Name <span className="support-optional">(optional)</span>
      </label>
      <input
        id={nameId}
        name="name"
        className="support-field"
        autoComplete="name"
        maxLength={supportLimits.name}
        defaultValue={name ?? ""}
      />
      {problem && (
        <p id={`${emailId}-problem`} className="support-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="support-ask-actions">
        <button
          type="submit"
          className="support-button"
          disabled={save.isPending}
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          className="support-link"
          onClick={() => {
            if (editing) setEditing(false);
            else {
              setSkippedEmail(true);
              setSkipped(true);
            }
          }}
        >
          {editing ? "Cancel" : "Not now"}
        </button>
      </div>
    </form>
  );
}

/* The composer ---------------------------------------------------------- */

function Composer({
  surface,
  userId,
  conversationId,
  into,
  fresh,
  onRefused,
  askEmail,
  inputRef,
  onWords,
  onSent,
}: {
  surface: SupportSurface;
  userId: string | null;
  /** Their conversation, to say they're typing in it; null before one. */
  conversationId: string | null;
  /** Written into this one of theirs, not the bubble's (an open one picked from the list). */
  into: string | null;
  /** A new chat, though their last one is still there to reopen. */
  fresh: boolean;
  /** The server said another chat is open: show that one. */
  onRefused: () => void;
  /** The team is away and doesn't know where to reply: ask with it. */
  askEmail: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** What's typed, once they pause, for help suggestions; none: no help. */
  onWords?: (words: string) => void;
  onSent: () => void;
}) {
  const afterSend = useAfterSend(userId);
  const refused = useOneOpenRefusal(userId);
  const id = useId();
  const message = useMessageBox({
    draftKey: "bubble",
    onWords,
    onTyping: conversationId ? () => sendSupportTyping(conversationId) : null,
    maxHeight: 132,
    box: inputRef,
  });
  const { text, left } = message;
  const files = usePendingFiles(false);
  const [email, setEmail] = useState("");
  const [emailProblem, setEmailProblem] = useState<string | null>(null);
  const trap = useRef<HTMLInputElement>(null);
  const send = useMutation({
    mutationFn: async ({
      body,
      email: replyTo,
      ids,
    }: {
      body: string;
      email: string | null;
      ids: string[];
    }) => {
      const website = trap.current?.value;
      const next = await sendSupportMessage({
        body,
        ...attachmentsOf(ids),
        surface,
        path: window.location.pathname.slice(0, 500),
        ...(website ? { website } : {}),
        ...(into ? { conversationId: into } : fresh ? { fresh: true } : {}),
      });
      // Where to reply goes once the message has made them a contact. The
      // message is in either way; if this fails, the panel asks again.
      if (!replyTo) return next;
      return saveSupportContact({ email: replyTo }).catch(() => next);
    },
    onSuccess: (next, { body, ids }) => {
      if (!into) analytics.track("support_started", { surface });
      message.sent(body);
      files.sent(ids);
      setEmail("");
      afterSend(next, into ?? undefined);
      if (!userId) setThreadHint(true);
      onSent();
    },
    onError: (failure) => {
      if (refused(failure)) onRefused();
    },
  });
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const body = text.trim();
    if (!files.sendable(body) || send.isPending) return;
    const replyTo = askEmail ? email.trim() : "";
    if (
      replyTo &&
      !supportContactInputSchema.safeParse({ email: replyTo }).success
    ) {
      setEmailProblem(
        "Enter an email address, like name@example.com, or leave it empty.",
      );
      return;
    }
    setEmailProblem(null);
    send.mutate({ body, email: replyTo || null, ids: files.ids });
  };
  return (
    <form className="support-compose" onSubmit={submit}>
      {askEmail && (
        <div className="support-away-ask">
          <label htmlFor={`${id}-email`} className="support-label">
            Your email <span className="support-optional">(optional)</span>
          </label>
          <input
            id={`${id}-email`}
            type="email"
            className="support-field"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            maxLength={254}
            value={email}
            aria-describedby={`${id}-email-help`}
            aria-invalid={emailProblem ? true : undefined}
            onChange={(event) => {
              setEmail(event.target.value);
              if (emailProblem) setEmailProblem(null);
            }}
          />
          <p id={`${id}-email-help`} className="support-ask-text">
            We'll answer there when we're back, if you've left.
          </p>
          {emailProblem && (
            <p className="support-problem" role="alert">
              {emailProblem}
            </p>
          )}
        </div>
      )}
      {send.isError && (
        <p className="support-problem" role="alert">
          {problemOf(send.error)}
        </p>
      )}
      <PendingFileList pending={files} />
      <div className="support-composer">
        <AttachButton pending={files} disabled={send.isPending} />
        <label htmlFor={id} className="support-sr">
          Message
        </label>
        <textarea
          ref={inputRef}
          id={id}
          className="support-input"
          rows={1}
          value={text}
          maxLength={supportLimits.body}
          placeholder="Write a message…"
          enterKeyHint={message.enterKeyHint}
          aria-describedby={left <= leftFrom ? `${id}-left` : undefined}
          onChange={(event) => {
            message.change(event.target.value);
            if (send.isError) send.reset();
          }}
          onKeyDown={(event) => {
            if (message.sends(event)) submit();
          }}
          onPaste={(event) => files.paste(event, send.isPending)}
        />
        {/* People never see this field; a bot that fills it in is ignored. */}
        <input
          ref={trap}
          type="text"
          name="website"
          className="support-trap"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
        />
        <button
          type="submit"
          className="support-send"
          aria-label="Send"
          disabled={!files.sendable(text) || send.isPending}
        >
          {send.isPending ? (
            <LoaderCircle className="support-spin" aria-hidden="true" />
          ) : (
            <ArrowUp aria-hidden="true" />
          )}
        </button>
      </div>
      {left <= leftFrom && (
        <p id={`${id}-left`} className="support-left">
          {leftText(left)}
        </p>
      )}
    </form>
  );
}

/** A chat's first words, for one opened from a reply email's link. */
function subjectOf(thread: SupportThread | null) {
  const first = thread?.messages.find((message) => message.kind === "customer");
  const words = first?.body.trim() ?? "";
  return words.length > supportLimits.subject
    ? `${words.slice(0, supportLimits.subject - 1)}…`
    : words;
}
