/*
 * The real-time channel (PRD 118, part A): one Server-Sent Events stream
 * per browser tab at `realtimePath`, from the site's own server. Messages
 * use it first; chat spaces (part B, `space:<id>` and `chat.changed`) and
 * an event's live room (part C, `event:<id>` and `room.changed`) add their
 * topics and events here.
 *
 * - Topics. A stream always hears its person's own topic, `user:<id>`.
 *   `?topics=` asks for more, comma separated (`space:<id>`, `event:<id>`);
 *   the server checks each against who may read it, and leaves out any it
 *   doesn't know or the person can't read (the `ready` event lists those
 *   it took).
 * - Events. Each is an SSE message with `id` (a number that only goes up),
 *   `event` (its type, below) and `data` (JSON `{ topic, data }`). A
 *   comment line every `realtimeHeartbeatMs` keeps proxies from closing the
 *   stream. A browser that reconnects sends `Last-Event-ID` and gets what
 *   it missed from the last few minutes; after longer it gets `reset`, and
 *   refetches.
 * - Sign-in. The session cookie decides who's listening; signed out is
 *   401, unless the browser holds a support visitor's cookie (PRD 140,
 *   support.ts): then it listens as that visitor, to their conversations. At each heartbeat the session is checked again (signed out ends
 *   the stream) and so is each topic (one they may no longer read is
 *   dropped).
 */
import { z } from "zod";
import { directMessageSchema } from "./messages.js";

export const realtimePath = "/api/realtime";
export const realtimeHeartbeatMs = 25_000;
/** How far back a reconnecting stream catches up, in minutes. */
export const realtimeReplayMinutes = 10;

export const realtimeTopicKinds = [
  "user",
  "space",
  "event",
  "support",
  "staff",
] as const;
export type RealtimeTopicKind = (typeof realtimeTopicKinds)[number];
export const realtimeTopicSchema = z
  .string()
  .regex(/^(?:user|space|event|support|staff):[A-Za-z0-9_-]{1,100}$/);
export const realtimeTopic = {
  user: (id: string) => `user:${id}`,
  space: (id: string) => `space:${id}`,
  event: (id: string) => `event:${id}`,
  /** PRD 140: a support conversation, for its customer. */
  support: (id: string) => `support:${id}`,
  /** PRD 140: the team's side of support (admins and the read-only demo). */
  staff: (id: "support") => `staff:${id}`,
};
/** A topic's kind and id, or null. */
export function realtimeTopicOf(topic: string) {
  if (!realtimeTopicSchema.safeParse(topic).success) return null;
  const at = topic.indexOf(":");
  return {
    kind: topic.slice(0, at) as RealtimeTopicKind,
    id: topic.slice(at + 1),
  };
}

/** Each event's data, by its type. */
export const realtimeEventData = {
  /**
   * The stream is open, on these topics. Events sent before it (between a
   * page's fetch and the stream, or committed out of id order while it was
   * away) may not come, so a client refetches what's on screen here, and
   * handles every event as if it might arrive twice.
   */
  ready: z.object({ topics: z.array(z.string()) }),
  /** Too much was missed to catch up: refetch what's on screen. */
  reset: z.object({}),
  /** A message in a conversation the listener is in. */
  "message.created": z.object({
    conversationId: z.string(),
    message: directMessageSchema,
  }),
  /** A message was taken down by its sender or a moderator. */
  "message.removed": z.object({
    conversationId: z.string(),
    messageId: z.string(),
  }),
  /** The listener read a conversation (in another tab, say). */
  "conversation.read": z.object({ conversationId: z.string() }),
  /**
   * PRD 118, part B: something changed in a chat space (a message, a reply
   * in a thread, a reaction, an edit or a moderator's action), on its
   * `space:` topic. Only ids: each listener refetches what it may see, so
   * held, hidden and demo-masked words never ride the stream.
   */
  "chat.changed": z.object({
    spaceId: z.string(),
    /** The message whose thread changed (the message itself, or a reply in it). */
    threadId: z.string(),
  }),
  /**
   * PRD 118, part C: something changed in an event's live room (a message,
   * a question, a vote, a moderator's action or someone coming in), on its
   * `event:` topic. Only the id: each listener reads the room again.
   */
  "room.changed": z.object({ eventId: z.string() }),
  /**
   * PRD 140: a support conversation changed (a message, a note, its
   * status or who it's assigned to). On `support:<id>` for its customer
   * (never for a note) and `staff:support` for the team. Only the id: each
   * listener refetches what it may see.
   */
  "support.changed": z.object({ conversationId: z.string() }),
  /**
   * PRD 140, part B1: someone is typing in a support conversation: the
   * team (on its customer's `support:<id>`, with the teammate's first name)
   * or the customer (on `staff:support`, with no name). Never for a note.
   * Shown until `supportLimits.typingMs` after the last one.
   */
  "support.typing": z.object({
    conversationId: z.string(),
    who: z.enum(["customer", "team"]),
    name: z.string().nullable(),
  }),
  /**
   * PRD 168, Part A: a new in-app notification was created for the listener
   * on their own `user:<id>` topic.
   */
  "notification.created": z.object({
    notificationId: z.string(),
    category: z.string(),
  }),
  /**
   * PRD 168, Part A: one notification (or all, when `notificationId` is null)
   * was marked read on the listener's own `user:<id>` topic.
   */
  "notification.read": z.object({
    notificationId: z.string().nullable(),
  }),
} as const;
export type RealtimeEventType = keyof typeof realtimeEventData;
export const realtimeEventTypes = Object.keys(
  realtimeEventData,
) as RealtimeEventType[];
export type RealtimeData<T extends RealtimeEventType> = z.infer<
  (typeof realtimeEventData)[T]
>;
/** What arrives in an event's `data`. */
export type RealtimeMessage<T extends RealtimeEventType = RealtimeEventType> = {
  topic: string;
  data: RealtimeData<T>;
};
