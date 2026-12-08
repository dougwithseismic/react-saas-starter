/*
 * The support bubble's panel (PRD 140), loaded the first time it opens:
 * the team's hello, the conversation (team replies with the teammate's
 * first name and face, events as small lines, links clickable, no HTML),
 * and the composer. A visitor who isn't signed in is asked, after their
 * first message, where the team can reply if they leave.
 *
 * A dialog: focus goes in when it opens and stays inside, Escape closes it
 * and gives focus back. Under 480px wide it fills the screen and the page
 * behind it stops scrolling; wider, it floats above the launcher and the
 * page scrolls as before. It's marked read while it's open, in view, and
 * the team has written something unread.
 */
import {
  isSafeUrl,
  type SupportMe,
  type SupportMessage,
  type SupportSurface,
  type SupportTeammate,
  supportContactInputSchema,
  supportLimits,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, LoaderCircle, X } from "lucide-react";
import {
  type FormEvent,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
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
import { sessionOptions } from "../auth/queries";
import { wrapTab } from "../site/kit/focus";
import { useScrollLock } from "../site/scroll-lock";
import {
  readSupport,
  saveSupportContact,
  sendSupportMessage,
  supportMeKey,
} from "./queries";
import { draft, setSkippedEmail, setThreadHint, skippedEmail } from "./state";
import "./panel.css";

const phoneQuery = "(max-width: 479px)";
const focusable =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([tabindex="-1"]), [tabindex="0"]';
const groupGapMs = 5 * 60_000;

/* Words and times ------------------------------------------------------ */

const webAddress = /https?:\/\/[^\s<>"]+/g;
const trailing = /[.,!?;:'")\]]+$/;

/** A message's text with its web addresses as links; never HTML. */
export function Linked({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const found of text.matchAll(webAddress)) {
    const start = found.index ?? 0;
    const href = found[0].replace(trailing, "");
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      href && isSafeUrl(href) ? (
        <a key={start} href={href} target="_blank" rel="noopener noreferrer">
          {href}
        </a>
      ) : (
        href
      ),
    );
    at = start + href.length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

const dayOf = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string, now: number) {
  const day = new Date(iso);
  const today = new Date(now);
  if (day.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(now - 86_400_000);
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: day.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}
function timeLabel(iso: string, now: number) {
  if (now - Date.parse(iso) < 60_000) return "Just now";
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** The time, kept current while the panel is open ("Just now" moves on). */
function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [on]);
  return now;
}

/* The conversation, arranged ------------------------------------------- */

type Group = {
  type: "group";
  side: "customer" | "team";
  author: SupportTeammate | null;
  messages: SupportMessage[];
};
type Item =
  | { type: "day"; key: string; label: string }
  | { type: "event"; message: SupportMessage }
  | Group;

/**
 * Day lines (none for a conversation that's all today), events, and runs
 * of messages from one side (one teammate) written within a few minutes
 * of each other. Notes never reach the customer; any that did would be
 * left out here too.
 */
export function arrange(messages: SupportMessage[], now: number): Item[] {
  const items: Item[] = [];
  let day = dayOf(new Date(now).toISOString());
  let group: Group | null = null;
  for (const message of messages) {
    if (message.kind === "note") continue;
    const on = dayOf(message.createdAt);
    if (on !== day) {
      items.push({
        type: "day",
        key: on,
        label: dayLabel(message.createdAt, now),
      });
      day = on;
      group = null;
    }
    if (message.kind === "event") {
      items.push({ type: "event", message });
      group = null;
      continue;
    }
    const side = message.kind === "customer" ? "customer" : "team";
    const last = group?.messages.at(-1);
    if (
      group &&
      last &&
      group.side === side &&
      (side === "customer" || group.author?.id === message.author?.id) &&
      Date.parse(message.createdAt) - Date.parse(last.createdAt) < groupGapMs
    )
      group.messages.push(message);
    else {
      group = {
        type: "group",
        side,
        author: message.author,
        messages: [message],
      };
      items.push(group);
    }
  }
  return items;
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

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

  const session = useQuery(sessionOptions);
  const signedIn = !!userId || !!me?.contact?.signedIn;
  const firstName = session.data?.user.name?.split(/\s+/)[0];
  const thread = me?.thread ?? null;
  const messages = thread?.messages ?? [];
  const items = useMemo(() => arrange(messages, now), [messages, now]);
  const team = useMemo(() => {
    const faces = new Map<string, SupportTeammate>();
    for (const message of [...messages].reverse())
      if (message.kind === "team" && message.author)
        faces.set(message.author.id, message.author);
    return [...faces.values()].slice(0, 3);
  }, [messages]);

  useMarkRead(open, userId, thread);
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: on a new message, the email ask, or opening
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (open && stick.current) element.scrollTop = element.scrollHeight;
  }, [newest, open, me?.contact?.email]);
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
          {team.length > 0 && (
            <div className="support-faces" aria-hidden="true">
              {team.map((teammate) => (
                <Face key={teammate.id} who={teammate} size={32} />
              ))}
            </div>
          )}
          <h2 id={titleId} className="support-title">
            Chat with us
          </h2>
          <p className="support-sub">
            {team.length > 0
              ? `${team.map((teammate) => teammate.name).join(", ")} ${team.length > 1 ? "are" : "is"} here to help.`
              : "Ask us anything. We reply right here."}
          </p>
        </div>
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
            <Face who={team[0] ?? null} />
            <div className="support-stack">
              <span className="support-who">{team[0]?.name ?? "The team"}</span>
              <p className="support-bubble">
                {firstName ? `Hi ${firstName}.` : "Hi there."} What can we help
                you with?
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
        </ol>
        {thread?.status === "resolved" && (
          <p className="support-note">
            This conversation is resolved. Write again any time.
          </p>
        )}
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
        inputRef={input}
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
}: {
  group: Group;
  now: number;
  fresh: (id: string) => boolean;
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
          <p
            key={message.id}
            className="support-bubble"
            data-new={fresh(message.id) ? "" : undefined}
          >
            {group.side === "customer" && (
              <span className="support-sr">You: </span>
            )}
            <Linked text={message.body} />
          </p>
        ))}
      </div>
      {last && (
        <span className="support-meta">
          <time dateTime={last.createdAt}>
            {timeLabel(last.createdAt, now)}
          </time>
        </span>
      )}
    </li>
  );
}

/**
 * Marks the conversation read when the team has written something they
 * haven't read, while the panel is open and the tab in view.
 */
function useMarkRead(
  open: boolean,
  userId: string | null,
  thread: SupportMe["thread"],
) {
  const client = useQueryClient();
  const marked = useRef<string | null>(null);
  const read = useMutation({
    mutationFn: readSupport,
    // Not marked after all: the next look tries again.
    onError: () => {
      marked.current = null;
    },
    onSuccess: () =>
      client.setQueryData<SupportMe>(supportMeKey(userId), (me) =>
        me?.thread ? { ...me, thread: { ...me.thread, unread: 0 } } : me,
      ),
  });
  const { mutate } = read;
  const unread = thread?.unread ?? 0;
  const lastTeam = thread?.messages
    .filter((message) => message.kind === "team")
    .at(-1)?.id;
  const latest = thread ? `${thread.id}:${lastTeam ?? unread}` : null;
  useEffect(() => {
    if (!open || !latest || unread === 0) return;
    const check = () => {
      if (document.visibilityState !== "visible" || marked.current === latest)
        return;
      marked.current = latest;
      mutate();
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [open, latest, unread, mutate]);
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
  inputRef,
  onSent,
}: {
  surface: SupportSurface;
  userId: string | null;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onSent: () => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const [text, setText] = useState(draft.text);
  const trap = useRef<HTMLInputElement>(null);
  useEffect(() => {
    draft.text = text;
  }, [text]);
  const send = useMutation({
    mutationFn: (body: string) => {
      const website = trap.current?.value;
      return sendSupportMessage({
        body,
        surface,
        path: window.location.pathname.slice(0, 500),
        ...(website ? { website } : {}),
      });
    },
    onSuccess: (next, body) => {
      // Clear only what was sent: anything typed while it sent stays.
      setText((current) => (current.trim() === body ? "" : current));
      client.setQueryData(supportMeKey(userId), next);
      if (!userId) setThreadHint(true);
      onSent();
    },
  });
  // The box grows with what's typed, up to a few lines.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on each change of text
  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`;
  }, [text, inputRef]);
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
  const left = supportLimits.body - text.length;
  return (
    <form className="support-compose" onSubmit={submit}>
      {send.isError && (
        <p className="support-problem" role="alert">
          {problemOf(send.error)}
        </p>
      )}
      <div className="support-composer">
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
          aria-describedby={left <= 200 ? `${id}-left` : undefined}
          onChange={(event) => {
            setText(event.target.value);
            if (send.isError) send.reset();
          }}
          onKeyDown={onKeyDown}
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
          disabled={!text.trim() || send.isPending}
        >
          {send.isPending ? (
            <LoaderCircle className="support-spin" aria-hidden="true" />
          ) : (
            <ArrowUp aria-hidden="true" />
          )}
        </button>
      </div>
      {left <= 200 && (
        <p id={`${id}-left`} className="support-left">
          {left === 1 ? "1 character left" : `${left} characters left`}
        </p>
      )}
    </form>
  );
}
