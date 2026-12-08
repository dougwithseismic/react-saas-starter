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
  supportContactInputSchema,
  supportDefaultGreeting,
  supportLimits,
  supportNextOpen,
  supportOpenNow,
  supportReplyTimeLabels,
} from "@repo/contracts";
import { initials } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, LoaderCircle, X } from "lucide-react";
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
} from "./chat-queries";
import { attachmentsOf, usePendingFiles } from "./files";
import { clock } from "./format";
import { leftFrom, leftText, useMessageBox } from "./message-box";
import { AskForPerson } from "./person";
import { supportMeKey } from "./queries";
import { ReplyPushOffer, ReplySoundToggle } from "./reply-alerts";
import { setSkippedEmail, setThreadHint, skippedEmail } from "./state";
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
import { type Typing, typingText, useTeamTyping } from "./typing";
import "./panel.css";

const phoneQuery = "(max-width: 479px)";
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
  const thread = me?.thread ?? null;
  const messages = thread?.messages ?? [];
  const items = useMemo(() => arrange(messages, now), [messages, now]);
  // Up to three of the team's faces: the server sends none when the admin
  // doesn't show them.
  const faces = widget?.team ?? noFaces;
  // Outside office hours: away, and when they're back in this visitor's
  // own time. No office hours, always in. Worked out once a minute.
  const hours = widget?.hours;
  const minute = Math.floor(now / 60_000);
  const { away, back } = useMemo(() => {
    if (hours === undefined) return { away: false, back: null };
    const at = new Date(minute * 60_000);
    if (supportOpenNow(hours, at)) return { away: false, back: null };
    return { away: true, back: supportNextOpen(hours, at) };
  }, [hours, minute]);
  const seen = seenByTeamId(thread);
  const typing = useTeamTyping(thread?.id ?? null, newestId(thread));
  const typist = useMemo(
    () => typistOf(typing?.name ?? null, messages, widget?.team),
    [typing?.name, messages, widget?.team],
  );
  // Help that may answer a first message, as it's typed.
  const suggest = !!widget?.suggestions && !thread;
  const [words, setWords] = useState("");
  const links = useHelpSuggestions(words, suggest);

  // Marked read while it's open, for each reply of the team's.
  const lastTeam = messages
    .filter((message) => message.kind === "team")
    .at(-1)?.id;
  useMarkRead(thread, {
    enabled: open,
    key: thread ? `${thread.id}:${lastTeam ?? thread.unread}` : null,
    onRead: () =>
      client.setQueryData<SupportMe>(supportMeKey(userId), (current) =>
        current?.thread
          ? { ...current, thread: { ...current.thread, unread: 0 } }
          : current,
      ),
  });
  // A visitor is asked where to reply just after their first message, so
  // what comes later (the team's answer) arrives below it.
  const firstMine = messages.find((message) => message.kind === "customer")?.id;
  const asking = me && !signedIn && firstMine ? me : null;

  // Messages that arrive while it's up slide in; the ones it opened with
  // don't.
  const initial = useRef<Set<string> | null>(null);
  if (!initial.current && me)
    initial.current = new Set(messages.map((message) => message.id));

  // Kept at the newest message unless they've scrolled up to read.
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const newest = messages.at(-1)?.id;
  const typingNow = !!typing;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new message, the email ask, typing, help, or opening
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (open && stick.current) element.scrollTop = element.scrollHeight;
  }, [newest, open, me?.contact?.email, typingNow, links.length]);
  useLayoutEffect(() => {
    if (open) stick.current = true;
  }, [open]);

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
        <div className="support-head-text">
          {faces.length > 0 && (
            <div className="support-faces" aria-hidden="true">
              {faces.map((teammate) => (
                <Face key={teammate.id} who={teammate} size={32} />
              ))}
            </div>
          )}
          <h2 id={titleId} className="support-title">
            Chat with us
          </h2>
          <p className="support-sub" data-away={away || undefined}>
            {faces.length > 0 && (
              <span className="support-names">
                {namesText(faces.map((teammate) => teammate.name))}
              </span>
            )}
            {away
              ? awayText(back, now)
              : widget
                ? supportReplyTimeLabels[widget.replyTime]
                : "Ask us anything. We reply right here."}
          </p>
        </div>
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
                data-new={
                  initial.current?.has(item.message.id) ? undefined : ""
                }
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
                  fresh={(messageId) => !initial.current?.has(messageId)}
                  seen={!!seen && item.messages.at(-1)?.id === seen}
                />
                {asking &&
                  item.messages.some((message) => message.id === firstMine) && (
                    <li className="support-ask-item">
                      <EmailAsk me={asking} userId={userId} />
                    </li>
                  )}
              </Fragment>
            ),
          )}
          {typing && <TypingItem typing={typing} who={typist} />}
        </ol>
        {links.length > 0 && <Suggestions links={links} />}
        {thread?.status === "resolved" && (
          <p className="support-note">
            This conversation is resolved. Write again any time.
          </p>
        )}
        {thread?.agentAnswering && thread.status !== "resolved" && (
          <AskForPerson userId={userId} />
        )}
        {signedIn && thread && <ReplyPushOffer />}
        {loading && !me && (
          <p className="support-note" role="status">
            <LoaderCircle className="support-spin" aria-hidden="true" />
            Loading your conversation…
          </p>
        )}
        {failed && (
          <div className="support-note" role="alert">
            We couldn't load your conversation.{" "}
            <button type="button" className="support-link" onClick={onRetry}>
              Try again
            </button>
          </div>
        )}
      </div>
      <Composer
        surface={surface}
        userId={userId}
        conversationId={thread?.id ?? null}
        askEmail={away && !signedIn && !thread && !me?.contact?.email}
        inputRef={input}
        onWords={suggest ? setWords : undefined}
        onSent={() => {
          stick.current = true;
        }}
      />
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
  askEmail,
  inputRef,
  onWords,
  onSent,
}: {
  surface: SupportSurface;
  userId: string | null;
  /** Their conversation, to say they're typing in it; null before one. */
  conversationId: string | null;
  /** The team is away and doesn't know where to reply: ask with it. */
  askEmail: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** What's typed, once they pause, for help suggestions; none: no help. */
  onWords?: (words: string) => void;
  onSent: () => void;
}) {
  const client = useQueryClient();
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
      });
      // Where to reply goes once the message has made them a contact. The
      // message is in either way; if this fails, the panel asks again.
      if (!replyTo) return next;
      return saveSupportContact({ email: replyTo }).catch(() => next);
    },
    onSuccess: (next, { body, ids }) => {
      message.sent(body);
      files.sent(ids);
      setEmail("");
      client.setQueryData(supportMeKey(userId), next);
      if (!userId) setThreadHint(true);
      onSent();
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
          enterKeyHint="send"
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
