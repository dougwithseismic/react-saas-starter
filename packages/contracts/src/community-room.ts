/*
 * An event's live room (PRD 118, part C): on an online event's page, from
 * 15 minutes before it starts until it ends, its stream plays (YouTube or
 * Vimeo embedded; a Zoom webinar's or any other link opens in a new tab;
 * no video is hosted here), beside a live chat and a Q&A tab where members
 * ask, upvote and see what's answered. The host pins one message. Who's in
 * the room shows while they have the page open, and counts as attending.
 *
 * Who reads and writes is the event's space's rule: whoever sees the event
 * reads its room; who can write there (not muted, banned or read-only)
 * writes while it's open; the host, the space's moderators and admins pin,
 * hide and mark questions answered. Slow mode counts the room's messages.
 * After the event the room reads as it was, and its pinned message, top
 * questions and chat go into the event's chat summary, once, and from there
 * into its replay lesson.
 *
 * Live: writes publish `room.changed` on the event's `event:<id>` topic
 * (ids only); each listener reads the room again through the API.
 */
import { z } from "zod";
import { communityAuthorSchema, communityBodyProblem } from "./community.js";
import { eventStatuses } from "./community-events.js";

export const eventRoomLimits = {
  /** A chat message's longest, in characters. */
  chat: 500,
  /** A question's longest. */
  question: 300,
  /** How many of the latest chat messages the room shows. */
  messages: 200,
  /** How many questions it shows, most upvoted first. */
  questions: 100,
  /** How many of the people in the room it names. */
  people: 50,
  /** How many questions the chat summary keeps. */
  summaryQuestions: 10,
} as const;

/** How often an open room's page says it's still there, in ms. */
export const eventRoomHeartbeatMs = 30_000;
/** How long after its last word someone still counts as in the room. */
export const eventRoomPresentMs = 75_000;

export const eventRoomKinds = ["chat", "question"] as const;
export type EventRoomKind = (typeof eventRoomKinds)[number];

/** What the host and moderators do to a message. */
export const eventRoomActions = [
  "pin",
  "unpin",
  "hide",
  "restore",
  "answer",
  "unanswer",
] as const;
export type EventRoomAction = (typeof eventRoomActions)[number];

// Control characters (tabs and line breaks aside) and the bidi overrides
// and isolates that can make a message read differently from what it says.
const unseen = /(?![\t\n])[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu;

export const eventRoomMessageInputSchema = z
  .strictObject({
    kind: z.enum(eventRoomKinds),
    body: z
      .string()
      .overwrite((value) => value.replace(unseen, ""))
      .trim()
      .min(1, "Write something first"),
  })
  .superRefine((value, ctx) => {
    const max = eventRoomLimits[value.kind];
    if (value.body.length > max)
      ctx.addIssue({
        code: "custom",
        path: ["body"],
        message: `Keep it under ${max} characters`,
      });
  });
export type EventRoomMessageInput = z.infer<typeof eventRoomMessageInputSchema>;

export const eventRoomModerateInputSchema = z.strictObject({
  action: z.enum(eventRoomActions),
});

export const eventRoomAuthorSchema = communityAuthorSchema.extend({
  /** The event's host, shown as a badge. */
  host: z.boolean(),
});

/** A chat message or a question. Plain text: no formatting. */
export const eventRoomMessageSchema = z.object({
  id: z.string(),
  kind: z.enum(eventRoomKinds),
  author: eventRoomAuthorSchema,
  body: z.string(),
  createdAt: z.string(),
  pinned: z.boolean(),
  /** Hidden by a moderator: only moderators see it, marked. */
  hidden: z.boolean(),
  /** A question the host marked answered. */
  answered: z.boolean(),
  /** A question's upvotes, and whether the viewer gave one. */
  votes: z.number().int(),
  voted: z.boolean(),
  can: z.object({
    vote: z.boolean(),
    delete: z.boolean(),
    moderate: z.boolean(),
  }),
});
export type EventRoomMessage = z.infer<typeof eventRoomMessageSchema>;

export const eventRoomSchema = z.object({
  eventId: z.string(),
  status: z.enum(eventStatuses),
  /** When it opens: 15 minutes before the start. */
  opensAt: z.string(),
  /** Whether members can write: from `opensAt` until the end. */
  open: z.boolean(),
  /** The host's pinned message. */
  pinned: eventRoomMessageSchema.nullable(),
  /** The latest chat messages, oldest first. */
  chat: z.array(eventRoomMessageSchema),
  /** Questions, most upvoted first (the earliest first among equals). */
  questions: z.array(eventRoomMessageSchema),
  /** Who has the room open now: a count, and the first names. */
  present: z.object({
    count: z.number().int(),
    people: z.array(eventRoomAuthorSchema),
  }),
  /** Everyone who was in the room at some point. */
  attended: z.number().int(),
  can: z.object({
    /** Write in the chat and ask questions now. */
    write: z.boolean(),
    /** Pin, hide and answer. */
    moderate: z.boolean(),
    /** Count as in the room (signed in, not read-only). */
    attend: z.boolean(),
  }),
  /** Why the viewer can't write, while the room is open. */
  note: z.string().nullable(),
  /** The space's slow mode, in seconds, for members. */
  slowModeSeconds: z.number().int().nullable(),
});
export type EventRoom = z.infer<typeof eventRoomSchema>;

/**
 * Its pinned message, top questions and chat as the event's chat summary
 * (markdown): plain lines, each message's words escaped so nothing in them
 * formats, then as much of the chat as fits the summary's length and the
 * community's formatting rules, saying how many messages it left out.
 */
export function eventRoomSummary(
  room: {
    pinned: { name: string; body: string } | null;
    questions: {
      name: string;
      body: string;
      votes: number;
      answered: boolean;
    }[];
    chat: { name: string; body: string; at: string }[];
    /** How many questions and chat messages there were, if more than listed. */
    asked?: number;
    said?: number;
    attended: number;
    timeZone: string;
  },
  { max = 19_000 }: { max?: number } = {},
): string {
  if (!room.pinned && !room.questions.length && !room.chat.length) return "";
  const asked = Math.max(room.asked ?? 0, room.questions.length);
  const said = Math.max(room.said ?? 0, room.chat.length);
  const intro = `${plural(room.attended, "member")} came to the room: ${plural(asked, "question")} and ${plural(said, "chat message")}.`;
  const pinned = room.pinned
    ? `Pinned by the host: ${plainWords(room.pinned.body)}`
    : "";
  const questions = room.questions.length
    ? `### Top questions\n\n${room.questions
        .map(
          (question, index) =>
            `${index + 1}. ${plainWords(question.body)} (${plainWords(question.name)}, ${plural(question.votes, "vote")}${question.answered ? ", answered" : ""})`,
        )
        .join("\n")}`
    : "";
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: room.timeZone,
  });
  const lines = room.chat.map(
    (message) =>
      `- ${time.format(new Date(message.at))} ${plainWords(message.name)}: ${plainWords(message.body)}`,
  );
  const fits = (text: string) =>
    text.length <= max && !communityBodyProblem(text);
  const join = (...blocks: string[]) => blocks.filter(Boolean).join("\n\n");
  // What comes before the chat, cut back if anything in it doesn't fit.
  const head =
    [join(intro, pinned, questions), join(intro, pinned), intro].find(fits) ??
    intro;
  const withChat = (n: number) =>
    n
      ? join(
          head,
          `### The chat\n\n${lines.slice(0, n).join("\n")}`,
          n < said ? `And ${plural(said - n, "more message")}.` : "",
        )
      : head;
  // The most of the chat that fits: once a line doesn't, no longer run does.
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(withChat(mid))) low = mid;
    else high = mid - 1;
  }
  return withChat(low);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const escaped = (value: string) =>
  value.replace(/[\\`*_~[\]<>|!#&]/g, (char) => `\\${char}`);
// An address would become a link (escaping doesn't stop that), one no
// moderator chose to put in the summary or the replay: it goes in as code.
const address = /(?<![\w/@])(?:https?:\/\/|www\.)[^\s`]+/gi;

/** A member's words on one line, with nothing in them read as formatting. */
function plainWords(value: string) {
  const line = value.replace(/\s+/g, " ").trim();
  let out = "";
  let at = 0;
  for (const match of line.matchAll(address)) {
    out += `${escaped(line.slice(at, match.index))}\`${match[0]}\``;
    at = match.index + match[0].length;
  }
  return out + escaped(line.slice(at));
}
