import { z } from "zod";
import { breakpoints } from "./layout.js";
import { isSafeUrl } from "./pages.js";

/* Comments and presence in the page editor (PRD 83, part A) ------------- */

export const commentLimits = {
  body: 2000,
  // Mentions in one comment; more are kept as text and email nobody.
  mentions: 20,
  // Open threads on one page; resolved ones don't count.
  threadsPerPage: 500,
  commentsPerThread: 200,
  // Threads marked read in one request.
  reads: 200,
};

/**
 * The editor beats every `beatSeconds` while the tab is visible. Someone is
 * shown while their last beat is younger than `staleSeconds`, and as editing
 * while a beat said so in the last `editingSeconds`.
 */
export const presenceLimits = {
  beatSeconds: 20,
  staleSeconds: 60,
  editingSeconds: 60,
};

// A mention is stored as `<@userId>` and shown with the person's current name.
const mentionToken = /<@([A-Za-z0-9_-]{1,64})>/g;
// Web addresses in plain text, without trailing punctuation.
const webAddress = /https?:\/\/[^\s<>"]+/g;
const trailing = /[.,!?;:'")\]]+$/;

/** The token a mention of this person is stored as. */
export const mentionOf = (id: string) => `<@${id}>`;

/** The people a comment mentions, once each, in order. */
export function mentionedIds(body: string): string[] {
  const ids: string[] = [];
  for (const found of body.matchAll(mentionToken)) {
    const id = found[1] as string;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

export type CommentPart =
  | { kind: "text"; text: string }
  | { kind: "mention"; id: string }
  | { kind: "link"; href: string; text: string };

export type LinkPart = Exclude<CommentPart, { kind: "mention" }>;

/**
 * Plain text as text and links, for showing it without HTML (a support
 * message, a comment's words). Only safe web addresses become links.
 */
export function linkParts(text: string): LinkPart[] {
  const parts: LinkPart[] = [];
  const pushText = (more: string) => {
    if (!more) return;
    const last = parts.at(-1);
    if (last?.kind === "text") last.text += more;
    else parts.push({ kind: "text", text: more });
  };
  let at = 0;
  for (const found of text.matchAll(webAddress)) {
    const start = found.index ?? 0;
    const href = found[0].replace(trailing, "");
    pushText(text.slice(at, start));
    if (href && isSafeUrl(href)) parts.push({ kind: "link", href, text: href });
    else pushText(href);
    at = start + href.length;
  }
  pushText(text.slice(at));
  return parts;
}

/**
 * A comment as text, mentions and links, for showing it without HTML. Only
 * safe web addresses become links; anything else stays text.
 */
export function commentParts(body: string): CommentPart[] {
  const parts: CommentPart[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.kind === "text") last.text += text;
    else parts.push({ kind: "text", text });
  };
  const linkify = (text: string) => {
    for (const part of linkParts(text))
      if (part.kind === "text") pushText(part.text);
      else parts.push(part);
  };
  let at = 0;
  for (const found of body.matchAll(mentionToken)) {
    const start = found.index ?? 0;
    linkify(body.slice(at, start));
    parts.push({ kind: "mention", id: found[1] as string });
    at = start + found[0].length;
  }
  linkify(body.slice(at));
  return parts;
}

/** A comment as plain text, mentions as "@Name" (emails and previews). */
export function commentText(
  body: string,
  names: ReadonlyMap<string, string> | Record<string, string>,
): string {
  const nameOf = (id: string) =>
    names instanceof Map
      ? names.get(id)
      : (names as Record<string, string>)[id];
  return body.replace(
    mentionToken,
    (_, id: string) => `@${nameOf(id) ?? "someone"}`,
  );
}

/** A thread's first words on one line, for its pin's accessible name. */
export function commentPreview(
  thread: {
    comments: readonly {
      body: string;
      mentions: readonly { id: string; name: string }[];
    }[];
  },
  max = 60,
): string {
  const first = thread.comments[0];
  if (!first) return "";
  const text = commentText(
    first.body,
    new Map(first.mentions.map((each) => [each.id, each.name])),
  ).replace(/\s+/g, " ");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * The composer's text with the people picked from the autocomplete turned
 * into tokens: each "@Name" of a picked person, longest names first so
 * "@Ada Lovelace" wins over "@Ada".
 */
export function encodeMentions(
  text: string,
  picked: readonly { id: string; name: string }[],
): string {
  const people = [...picked].sort((a, b) => b.name.length - a.name.length);
  let out = text;
  for (const person of people) {
    const escaped = person.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(
      new RegExp(`@${escaped}(?![\\p{L}\\p{N}])`, "gu"),
      mentionOf(person.id),
    );
  }
  return out;
}

/**
 * A stored comment back into the composer's text, with who it mentions.
 * `plain` are people named as text only (no longer admins): their names
 * come back as words, not mentions.
 */
export function decodeMentions(
  body: string,
  people: readonly { id: string; name: string }[],
  plain: readonly { id: string; name: string }[] = [],
): { text: string; picked: { id: string; name: string }[] } {
  const picked: { id: string; name: string }[] = [];
  const text = body.replace(mentionToken, (_, id: string) => {
    const person = people.find((entry) => entry.id === id);
    if (!person) {
      const named = plain.find((entry) => entry.id === id);
      return `@${named?.name ?? "someone"}`;
    }
    if (!picked.some((entry) => entry.id === id)) picked.push(person);
    return `@${person.name}`;
  });
  return { text, picked };
}

export const commentBreakpointSchema = z.enum(breakpoints);

/**
 * Where a pin sits: the Craft node under the click, as fractions of its box,
 * the breakpoint it was made at, and its place in the page frame at that
 * width (CSS pixels), used once the node is gone.
 */
export const commentAnchorSchema = z.object({
  nodeId: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9_-]+$/)
    .nullable(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  pageX: z.number().min(0).max(10_000),
  pageY: z.number().min(0).max(1_000_000),
  breakpoint: commentBreakpointSchema,
});
export type CommentAnchor = z.infer<typeof commentAnchorSchema>;

export const commentPersonSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
});
export type CommentPerson = z.infer<typeof commentPersonSchema>;

export const pageCommentSchema = z.object({
  id: z.string(),
  // Null once the author's account is deleted.
  author: commentPersonSchema.nullable(),
  // Plain text with mentions as `<@userId>`.
  body: z.string(),
  // The people mentioned, with their current names. Only someone who can
  // be mentioned now (an admin who isn't banned) shows as a mention; the
  // rest read as plain text.
  mentions: z.array(
    z.object({ id: z.string(), name: z.string(), mentionable: z.boolean() }),
  ),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
});
export type PageComment = z.infer<typeof pageCommentSchema>;

export const pageCommentThreadSchema = z.object({
  id: z.string(),
  pageId: z.string(),
  anchor: commentAnchorSchema,
  // The first comment, then the replies, oldest first.
  comments: z.array(pageCommentSchema),
  resolvedAt: z.string().nullable(),
  resolvedBy: commentPersonSchema.nullable(),
  // Someone else commented since the caller last opened it.
  unread: z.boolean(),
  createdAt: z.string(),
  // The newest comment's time, or when it was resolved or reopened.
  lastActivityAt: z.string(),
});
export type PageCommentThread = z.infer<typeof pageCommentThreadSchema>;

export const pageCommentListSchema = z.object({
  threads: z.array(pageCommentThreadSchema),
});
export type PageCommentList = z.infer<typeof pageCommentListSchema>;

export const commentBodySchema = z
  .string()
  .trim()
  .min(1, "Write a comment first")
  .max(
    commentLimits.body,
    `Keep comments under ${commentLimits.body.toLocaleString("en")} characters`,
  );

export const pageCommentThreadInputSchema = z.object({
  body: commentBodySchema,
  anchor: commentAnchorSchema,
});
export type PageCommentThreadInput = z.infer<
  typeof pageCommentThreadInputSchema
>;

export const pageCommentInputSchema = z.object({ body: commentBodySchema });
export type PageCommentInput = z.infer<typeof pageCommentInputSchema>;

/**
 * Threads the caller has read, each up to the newest comment they were
 * shown (its `createdAt`), so a reply that arrived since stays unread.
 */
export const pageCommentReadSchema = z.object({
  threads: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        seen: z.iso.datetime({ offset: true }),
      }),
    )
    .min(1)
    .max(commentLimits.reads),
});
export type PageCommentRead = z.infer<typeof pageCommentReadSchema>;

/** The admins a comment can mention. */
export const commentPeopleSchema = z.object({
  people: z.array(commentPersonSchema),
});
export type CommentPeople = z.infer<typeof commentPeopleSchema>;

export const presenceStatuses = ["editing", "viewing"] as const;
export const presenceStatusSchema = z.enum(presenceStatuses);
export type PresenceStatus = z.infer<typeof presenceStatusSchema>;

export const presencePersonSchema = commentPersonSchema.extend({
  status: presenceStatusSchema,
  seenAt: z.string(),
});
export type PresencePerson = z.infer<typeof presencePersonSchema>;

/** Who else has a page open in the editor, and its draft's `updatedAt`. */
export const pagePresenceSchema = z.object({
  people: z.array(presencePersonSchema),
  updatedAt: z.string(),
});
export type PagePresence = z.infer<typeof pagePresenceSchema>;

export const presenceTabSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, "Not a tab id");

export const presenceBeatSchema = z.object({
  // A random id per editor tab, so two tabs of one person count once.
  tab: presenceTabSchema,
  editing: z.boolean(),
});
export type PresenceBeat = z.infer<typeof presenceBeatSchema>;

/** Every page someone has open, for Admin → Pages. */
export const pagesPresenceSchema = z.object({
  pages: z.array(
    z.object({ pageId: z.string(), people: z.array(presencePersonSchema) }),
  ),
});
export type PagesPresence = z.infer<typeof pagesPresenceSchema>;

/** A page's comment, open in the page editor. */
export const pageCommentPath = (pageId: string, threadId: string) =>
  `/admin/pages/${encodeURIComponent(pageId)}/edit?comment=${encodeURIComponent(threadId)}`;
