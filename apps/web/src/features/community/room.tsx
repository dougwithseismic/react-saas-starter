/*
 * An event's live room (PRD 118, part C), on an online event's page from
 * 15 minutes before it starts until it ends: the stream (YouTube or Vimeo
 * plays here once asked; any other link opens in a new tab), the host's
 * pinned message, who's in the room, a live chat and a Q&A tab where
 * members upvote questions and the host marks them answered.
 *
 * The stream says only that something changed (`room.changed`, at most
 * once a second); the room is read again through the API, which decides
 * what this member may see, after a spread delay so a full room doesn't
 * ask at once.
 * While the page shows, a signed-in member says they're there every 30
 * seconds, which counts them in the room and as having come.
 */
import {
  type CommunityEvent,
  type EventRoom,
  type EventRoomAction,
  type EventRoomKind,
  type EventRoomMessage,
  eventRoomHeartbeatMs,
  eventRoomLimits,
  joinOpensAt,
  parseVideoUrl,
  realtimeTopic,
  slowModeLabel,
  videoEmbedSrc,
  videoPoster,
  videoProviders,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowBigUp, Check, Pin, Play, Radio } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useConsent } from "../../lib/consent";
import { useRealtimeEvent, useRealtimeTopic } from "../../lib/realtime";
import { AuthorBadge, AuthorName, Avatar, ConfirmButton } from "./body";
import { Clock, resetSpreadMs, useSoon } from "./chat";
import { problemOf, room as roomApi, roomOptions } from "./queries";

/** Whether the room is open now (or opening): from 15 minutes before to the end. */
export function roomShows(event: CommunityEvent, at: number) {
  if (event.place !== "online" || !event.online) return false;
  if (event.status === "live") return true;
  return (
    event.status === "upcoming" && at >= joinOpensAt(event.startsAt).getTime()
  );
}

/** The time, ticking every `ms`, so a page notices the room opening. */
export function useNow(ms = 15_000) {
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setAt(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return at;
}

/** How long after a change the room is read again: spread, so 300 members don't ask at once. */
const refetchMs = () => 400 + Math.random() * 800;

export function LiveRoom({ event }: { event: CommunityEvent }) {
  const client = useQueryClient();
  const options = roomOptions(event.id);
  const query = useQuery(options);
  const refresh = useSoon(() => void query.refetch(), refetchMs);
  const set = (room: EventRoom) => client.setQueryData(options.queryKey, room);
  useRealtimeTopic(realtimeTopic.event(event.id));
  useRealtimeEvent("room.changed", ({ data }) => {
    if (data.eventId === event.id) refresh();
  });
  useRealtimeEvent("ready", () => refresh());
  useRealtimeEvent("reset", () => {
    setTimeout(refresh, Math.random() * resetSpreadMs);
  });
  usePresence(event.id, !!query.data?.open && !!query.data.can.attend, set);
  const [tab, setTab] = useState<EventRoomKind>("chat");
  const tabsId = useId();
  const room = query.data;
  return (
    <section className="cm-live" aria-label="The live room">
      {event.online?.stream && (
        <Stream url={event.online.stream} title={event.title} />
      )}
      <div className="cm-live-side">
        {query.isError ? (
          <p role="alert" className="cm-problem">
            {problemOf(query.error)}
          </p>
        ) : !room ? (
          <div className="cm-skeleton cm-live-loading" aria-busy="true">
            <span className="cm-sr">Opening the live room</span>
          </div>
        ) : (
          <>
            <header className="cm-live-head">
              <span
                className="cm-live-state"
                data-live={room.status === "live" || undefined}
              >
                {room.status === "live" ? "Live now" : "Opening soon"}
              </span>
              <Present room={room} />
            </header>
            {room.pinned && (
              <Pinned message={room.pinned} eventId={event.id} onChange={set} />
            )}
            <div
              className="cm-live-tabs"
              role="tablist"
              aria-label="Chat and questions"
            >
              {(["chat", "question"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  id={`${tabsId}-${kind}`}
                  aria-controls={`${tabsId}-${kind}-panel`}
                  aria-selected={tab === kind}
                  className="cm-live-tab"
                  onClick={() => setTab(kind)}
                >
                  {kind === "chat" ? "Chat" : "Q&A"}
                  {kind === "question" && room.questions.length > 0 && (
                    <span className="cm-count">{room.questions.length}</span>
                  )}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              id={`${tabsId}-${tab}-panel`}
              aria-labelledby={`${tabsId}-${tab}`}
              className="cm-live-panel"
            >
              {tab === "chat" ? (
                <ChatList room={room} eventId={event.id} onChange={set} />
              ) : (
                <Questions room={room} eventId={event.id} onChange={set} />
              )}
            </div>
            <Composer room={room} eventId={event.id} kind={tab} onSent={set} />
            <p className="cm-muted cm-small">
              Afterwards, the pinned message, the top questions and the chat go
              into the event's summary and its replay.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

/** Says they're here now, every 30 seconds while the page shows. */
function usePresence(
  eventId: string,
  on: boolean,
  onRoom: (room: EventRoom) => void,
) {
  const latest = useRef(onRoom);
  useLayoutEffect(() => {
    latest.current = onRoom;
  });
  useEffect(() => {
    if (!on) return;
    let stopped = false;
    const beat = () => {
      if (document.visibilityState !== "visible") return;
      roomApi.here(eventId).then(
        (room) => !stopped && latest.current(room),
        () => {},
      );
    };
    beat();
    const timer = setInterval(beat, eventRoomHeartbeatMs);
    document.addEventListener("visibilitychange", beat);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [eventId, on]);
}

/**
 * The stream: a YouTube or Vimeo player once asked for (nothing loads from
 * them before: YouTube's poster waits for the visitor to allow other
 * sites' content, and until then the button says where it plays from), or
 * any other link (a Zoom webinar's) in a new tab.
 */
function Stream({ url, title }: { url: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  const { allowed } = useConsent();
  const noteId = useId();
  const video = parseVideoUrl(url);
  if (!video || video.provider === "loom")
    return (
      <div className="cm-live-stage cm-live-link">
        <Radio size={20} aria-hidden="true" />
        <p className="cm-live-link-text">The stream plays on its own site.</p>
        <a
          href={url}
          className="site-btn"
          data-variant="dark"
          target="_blank"
          rel="noreferrer noopener"
        >
          Open the stream
        </a>
      </div>
    );
  const poster = allowed ? videoPoster(video) : null;
  return (
    <div className="cm-live-stage">
      {playing ? (
        <iframe
          src={videoEmbedSrc(video)}
          title={`${title}: the stream`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <button
          type="button"
          className="cm-live-play"
          aria-describedby={allowed ? undefined : noteId}
          onClick={() => setPlaying(true)}
        >
          {poster && <img src={poster.src} alt="" loading="lazy" />}
          <span className="cm-live-play-label">
            <Play size={18} aria-hidden="true" /> Play the stream
          </span>
          {!allowed && (
            <span id={noteId} className="cm-live-play-note">
              {`Plays from ${videoProviders[video.provider]}`}
            </span>
          )}
        </button>
      )}
    </div>
  );
}

function Present({ room }: { room: EventRoom }) {
  const { count, people } = room.present;
  if (!count) return <span className="cm-muted cm-small">No one here yet</span>;
  const shown = people.slice(0, 5);
  return (
    <span className="cm-live-present">
      <span className="cm-live-faces" aria-hidden="true">
        {shown.map((person, index) => (
          <Avatar key={person.id ?? index} author={person} size={22} />
        ))}
      </span>
      <span
        className="cm-small"
        title={people.map((person) => person.name).join(", ")}
      >
        {count === 1 ? "1 here" : `${count} here`}
      </span>
    </span>
  );
}

/**
 * The host's pinned message, the one place it shows: the chat and the
 * questions leave it out (`unpinned`), and its actions (Unpin, for the
 * host) are here.
 */
function Pinned({
  message,
  eventId,
  onChange,
}: {
  message: EventRoomMessage;
  eventId: string;
  onChange: (room: EventRoom) => void;
}) {
  return (
    <section className="cm-live-pinned" aria-label="Pinned by the host">
      <p className="cm-room-meta">
        <Pin size={12} aria-hidden="true" />
        Pinned by the host
      </p>
      <Message message={message} eventId={eventId} onChange={onChange} pinned />
    </section>
  );
}

/** A list's messages without the pinned one, which shows above them. */
export const unpinned = (room: EventRoom, list: EventRoomMessage[]) =>
  room.pinned ? list.filter((each) => each.id !== room.pinned?.id) : list;

/** The latest chat, oldest first; it stays at the bottom while you're there. */
function ChatList({
  room,
  eventId,
  onChange,
}: {
  room: EventRoom;
  eventId: string;
  onChange: (room: EventRoom) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const atBottom = useRef(true);
  const chat = unpinned(room, room.chat);
  const last = chat.at(-1)?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when the newest message changes
  useLayoutEffect(() => {
    const box = list.current;
    if (box && atBottom.current) box.scrollTop = box.scrollHeight;
  }, [last]);
  if (!room.chat.length)
    return (
      <p className="cm-muted cm-small cm-live-empty">
        {room.open
          ? "No messages yet. Say hello."
          : "No one wrote in the chat."}
      </p>
    );
  // Only the pinned message so far: it shows above.
  if (!chat.length) return null;
  return (
    <ol
      ref={list}
      className="cm-live-list"
      aria-label="Chat messages"
      onScroll={(event) => {
        const box = event.currentTarget;
        atBottom.current =
          box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      }}
    >
      {chat.map((message) => (
        <li key={message.id}>
          <Message message={message} eventId={eventId} onChange={onChange} />
        </li>
      ))}
    </ol>
  );
}

function Questions({
  room,
  eventId,
  onChange,
}: {
  room: EventRoom;
  eventId: string;
  onChange: (room: EventRoom) => void;
}) {
  if (!room.questions.length)
    return (
      <p className="cm-muted cm-small cm-live-empty">
        {room.open
          ? "No questions yet. Ask one, and upvote the ones you want answered."
          : "No one asked a question."}
      </p>
    );
  const questions = unpinned(room, room.questions);
  if (!questions.length) return null;
  return (
    <ol className="cm-live-list" aria-label="Questions, most upvoted first">
      {questions.map((message) => (
        <li key={message.id}>
          <Message message={message} eventId={eventId} onChange={onChange} />
        </li>
      ))}
    </ol>
  );
}

const actionLabels: Record<EventRoomAction, string> = {
  pin: "Pin",
  unpin: "Unpin",
  hide: "Hide",
  restore: "Restore",
  answer: "Mark answered",
  unanswer: "Not answered",
};

function Message({
  message,
  eventId,
  onChange,
  pinned = false,
}: {
  message: EventRoomMessage;
  eventId: string;
  onChange: (room: EventRoom) => void;
  /** In the pinned strip, which says it's pinned already. */
  pinned?: boolean;
}) {
  const act = useMutation({
    mutationFn: (
      what: EventRoomAction | "delete" | "vote" | "unvote",
    ): Promise<EventRoom> =>
      what === "delete"
        ? roomApi.remove(eventId, message.id)
        : what === "vote" || what === "unvote"
          ? roomApi.vote(eventId, message.id, what === "vote")
          : roomApi.moderate(eventId, message.id, what),
    onSuccess: onChange,
  });
  const question = message.kind === "question";
  const actions: EventRoomAction[] = message.hidden
    ? ["restore"]
    : [
        message.pinned ? "unpin" : "pin",
        ...(question
          ? [message.answered ? ("unanswer" as const) : ("answer" as const)]
          : []),
        "hide",
      ];
  return (
    <article
      className="cm-live-msg"
      data-hidden={message.hidden || undefined}
      data-answered={message.answered || undefined}
    >
      {question && (
        <button
          type="button"
          className="cm-live-vote"
          aria-pressed={message.voted}
          aria-label={`Upvote: ${message.votes} ${message.votes === 1 ? "vote" : "votes"}`}
          disabled={!message.can.vote || act.isPending}
          onClick={() => act.mutate(message.voted ? "unvote" : "vote")}
        >
          <ArrowBigUp size={16} aria-hidden="true" />
          <span>{message.votes}</span>
        </button>
      )}
      <div className="cm-room-main">
        <p className="cm-room-meta">
          <AuthorName author={message.author} />
          {message.author.host ? (
            <span className="cm-badge" data-role="moderator">
              Host
            </span>
          ) : (
            <AuthorBadge
              role={message.author.role}
              level={message.author.level}
            />
          )}
          <span aria-hidden="true"> · </span>
          <Clock at={message.createdAt} />
          {message.pinned && !pinned && (
            <span className="cm-flag">
              <Pin size={12} aria-hidden="true" />
              Pinned
            </span>
          )}
          {message.answered && (
            <span className="cm-flag" data-tone="done">
              <Check size={12} aria-hidden="true" />
              Answered
            </span>
          )}
          {message.hidden && <span className="cm-flag">Hidden</span>}
        </p>
        <p className="cm-live-body">{message.body}</p>
        {(message.can.moderate || message.can.delete) && (
          <div className="cm-actions-row cm-room-actions">
            {message.can.moderate &&
              actions.map((action) => (
                <button
                  key={action}
                  type="button"
                  className="cm-action"
                  disabled={act.isPending}
                  onClick={() => act.mutate(action)}
                >
                  {actionLabels[action]}
                </button>
              ))}
            {message.can.delete && (
              <ConfirmButton
                label="Delete"
                question={
                  question ? "Delete this question?" : "Delete this message?"
                }
                disabled={act.isPending}
                onConfirm={() => act.mutate("delete")}
              />
            )}
          </div>
        )}
        {act.isError && (
          <p role="alert" className="cm-problem">
            {problemOf(act.error)}
          </p>
        )}
      </div>
    </article>
  );
}

function Composer({
  room,
  eventId,
  kind,
  onSent,
}: {
  room: EventRoom;
  eventId: string;
  kind: EventRoomKind;
  onSent: (room: EventRoom) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: (body: string) => roomApi.send(eventId, { kind, body }),
    onSuccess: (updated, body) => {
      // Clear only what was sent: anything typed while it sent stays.
      setText((current) => (current.trim() === body ? "" : current));
      onSent(updated);
    },
  });
  if (!room.open) return null;
  if (!room.can.write)
    return room.note ? <p className="cm-note cm-small">{room.note}</p> : null;
  const label = kind === "chat" ? "Message the room" : "Ask a question";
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
    <form className="cm-room-box" onSubmit={submit} aria-label={label}>
      <div className="cm-message-box">
        <label htmlFor={id} className="cm-sr">
          {label}
        </label>
        <textarea
          id={id}
          className="cm-input cm-textarea"
          rows={2}
          value={text}
          maxLength={eventRoomLimits[kind]}
          placeholder={
            kind === "chat" ? "Say something" : "Ask the host a question"
          }
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={send.isPending || !text.trim()}
        >
          {send.isPending ? "Sending…" : kind === "chat" ? "Send" : "Ask"}
        </button>
      </div>
      {room.slowModeSeconds ? (
        <p className="cm-muted cm-small">
          Slow mode: one message every {slowModeLabel(room.slowModeSeconds)}{" "}
          here.
        </p>
      ) : null}
      {send.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(send.error)}
        </p>
      )}
    </form>
  );
}
