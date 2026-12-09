/*
 * The community (PRD 102, part A1): spaces, posts and their replies,
 * reactions, mentions, the in-app bell and moderators. Its home is a system
 * page designed in the editor, shown at the address Site settings →
 * Community names (`/community` until changed). Imports only the site's
 * reserved paths, the paywall rules and the Markdown checks, so pages.ts can
 * read it.
 */
import { z } from "zod";
import {
  joinOff,
  joinOutcomes,
  joinRequestSchema,
  joinSettingsSchema,
  joinStateSchema,
} from "./community-join.js";
import {
  dialectIssue,
  isMarkdownImageSrc,
  markdownLinkProblem,
  markdownTree,
} from "./markdown.js";
import {
  type AccessViewer,
  accessRuleSchema,
  communityLevelCount,
  passes,
  ruleSentence,
  unlockLevelSchema,
  whyLockedText,
} from "./paywalls.js";
import { pollInputSchema, pollSchema, pollViewSchema } from "./polls.js";
import { reservedPaths } from "./site.js";

/* Limits ---------------------------------------------------------------- */

export const communityLimits = {
  spaceName: 60,
  spaceDescription: 300,
  emoji: 16,
  groupName: 60,
  spaces: 100,
  groups: 30,
  title: 140,
  /** A post's or reply's Markdown. */
  body: 20_000,
  /** Posts a feed or space page loads at a time. */
  page: 20,
  /** Replies a thread shows; one level, so this is the whole thread. */
  replies: 500,
  search: 100,
  searchResults: 30,
  notifications: 30,
  mentions: 20,
  /**
   * How many people one member's posts, replies and edits can notify by
   * mentioning them, per `communityMentionWindowMs`.
   */
  mentionNotices: 40,
  /** How deep quotes and lists can sit inside each other in a body. */
  nesting: 10,
  /**
   * Formatting marks (`*`, `_`, `~`) a body can have outside code blocks:
   * the parser's time grows with the square of their number.
   */
  marks: 1000,
  /** How many people a "who reacted" list names. */
  reactors: 50,
  /** A chat space's message, or a reply in its thread (PRD 118, part B). */
  chatMessage: 4_000,
  /** Chat messages a chat space loads at a time. */
  chatPage: 50,
} as const;

/** The window `communityLimits.mentionNotices` counts in. */
export const communityMentionWindowMs = 10 * 60_000;
/**
 * A member's replies and mentions tell the same person once a minute at
 * most: the next ones in that minute are kept (names show, unread markers
 * move) but don't ring the bell again.
 */
export const communityNoticeGapMs = 60_000;

/** Edits in the first 15 minutes are free; later ones show "edited". */
export const communityEditWindowMs = 15 * 60_000;
/** How long a moderator can restore a deleted post or reply. */
export const communityRestoreDays = 30;
/** A visit ends after this long away: "new since your last visit" starts there. */
export const communityVisitGapMs = 30 * 60_000;

/* Spaces ---------------------------------------------------------------- */

/**
 * Discussion (posts and threads), announcements (only admins and
 * moderators post; members reply), course (for a PRD 99 course's
 * students) and chat (PRD 118, part B: short messages, live, newest at
 * the bottom, each with its own thread). Events arrive with part B.
 */
export const spaceTypes = [
  "discussion",
  "announcements",
  "course",
  "chat",
] as const;
export const spaceTypeSchema = z.enum(spaceTypes);
export type SpaceType = z.infer<typeof spaceTypeSchema>;
export const spaceTypeLabels: Record<SpaceType, string> = {
  discussion: "Discussion",
  announcements: "Announcements",
  course: "Course",
  chat: "Chat",
};
/** What each kind is, as Admin → Community says under its choice. */
export const spaceTypeHints: Record<SpaceType, string> = {
  discussion: "Members post and reply.",
  announcements: "Only admins and moderators post; members reply.",
  course: "For the students of a course, while the course opens for them.",
  chat: "Members talk in one running conversation, newest at the bottom, and reply to a message in its own thread.",
};

/**
 * Who can read a space: everyone signed in, these plans or a feature (PRD
 * 94's rules, written the same), the students of a course, or members at a
 * level and above (part C).
 */
export const spaceAccessSchema = z
  .union([
    ...accessRuleSchema.options,
    z.strictObject({ course: z.string().trim().min(1).max(100) }),
    z.strictObject({ level: unlockLevelSchema }),
  ])
  // "Free with your email" is for pages: everyone here is signed in.
  .refine(
    (rule) => !("email" in rule),
    "Everyone in the community is signed in: choose who among them can read the space",
  );
export type SpaceAccess = z.infer<typeof spaceAccessSchema>;
/** A stored rule, or null when this build can't read it (it then locks to staff). */
export function readSpaceAccess(value: unknown): SpaceAccess | null {
  return spaceAccessSchema.safeParse(value).data ?? null;
}

/** A course as a course space needs it: its id, whether it opens, its title. */
export type SpaceCourse = {
  id: string;
  title: string;
  /** Whether the course itself still opens for this viewer (PRD 99). */
  opens: boolean;
};

/**
 * Whether a viewer can read a space. Staff and the space's moderators
 * always can; nobody signed out can. A course space needs an enrolment
 * (`courseClocks` holds one per enrolment) in a course that still opens
 * for them, so a lapsed plan closes it again. A rule this build can't
 * read, or a deleted course, opens for no one else.
 */
export function spaceOpens(
  access: SpaceAccess | null,
  viewer: AccessViewer,
  {
    moderator = false,
    course,
  }: { moderator?: boolean; course?: SpaceCourse | null } = {},
): boolean {
  if (viewer.staff || moderator) return true;
  if (!viewer.signedIn || !access) return false;
  if ("course" in access)
    return (
      !!course &&
      course.id === access.course &&
      course.opens &&
      !!viewer.courseClocks?.[access.course]
    );
  // Part C: their level, worked out on the server from their points.
  if ("level" in access) return (viewer.level ?? 1) >= access.level;
  return passes(access, viewer);
}

/** What unlocks a space, as one sentence for its locked card. */
export function spaceLockText(
  access: SpaceAccess | null,
  { signedIn, courseTitle }: { signedIn: boolean; courseTitle?: string | null },
): string {
  if (!signedIn) return "Sign in to read this space.";
  if (!access) return "Only moderators can read this space.";
  if ("course" in access)
    return courseTitle
      ? `For students of ${courseTitle}. Start the course to join in.`
      : "For the students of a course that's no longer offered.";
  if ("level" in access)
    return `Unlocks at level ${access.level}. Members earn points when others find their posts useful.`;
  return whyLockedText(access);
}

/** Who can read a space, for Admin → Community. */
export function spaceAccessSentence(
  access: SpaceAccess | null,
  courseTitle?: string | null,
): string {
  if (!access) return "Only moderators and admins (its rule can't be read).";
  if ("course" in access)
    return courseTitle
      ? `Students enrolled in ${courseTitle}.`
      : "Students of a deleted course: only moderators and admins.";
  if ("signedIn" in access) return "Everyone signed in.";
  if ("level" in access) return `Members at level ${access.level} and above.`;
  return ruleSentence(access);
}

const segment = "[a-z0-9]+(?:-[a-z0-9]+)*";
/**
 * Addresses inside the community that it or later parts use, so no space
 * takes them: a member's settings and the moderation queue (part A2),
 * events (part B), the member directory and leaderboard (part C), and
 * direct messages (PRD 118, part A).
 */
export const reservedSpaceSlugs = [
  "events",
  "members",
  "leaderboard",
  "search",
  "notifications",
  "settings",
  "moderation",
  "new",
  "messages",
] as const;
export const spaceSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Give the space an address")
  .max(60)
  .regex(
    new RegExp(`^${segment}$`),
    "Use lowercase letters, numbers and single hyphens",
  )
  .refine(
    (value) => !(reservedSpaceSlugs as readonly string[]).includes(value),
    "The community keeps that address for itself",
  );

/**
 * Slow mode (part A2): how long a member waits between posts and replies
 * in a space. Moderators and admins aren't slowed.
 */
export const slowModeChoices = [0, 10, 30, 60, 300, 900, 3600] as const;
/** "Off", "30 seconds", "5 minutes", "1 hour". */
export function slowModeLabel(seconds: number): string {
  if (seconds <= 0) return "Off";
  if (seconds < 60) return `${seconds} seconds`;
  if (seconds < 3600) {
    const minutes = Math.round(seconds / 60);
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  const hours = Math.round(seconds / 3600);
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

export const spaceInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Name the space")
    .max(communityLimits.spaceName),
  slug: spaceSlugSchema,
  emoji: z.string().trim().max(communityLimits.emoji).default(""),
  description: z
    .string()
    .trim()
    .max(communityLimits.spaceDescription)
    .default(""),
  type: spaceTypeSchema,
  access: spaceAccessSchema,
  groupId: z.string().min(1).max(100).nullable().default(null),
  slowModeSeconds: z
    .number()
    .int()
    .refine(
      (value) => (slowModeChoices as readonly number[]).includes(value),
      "Choose one of the slow mode settings",
    )
    .default(0),
  /** PRD 124, part A: questions and approval first. Left out: kept. */
  join: joinSettingsSchema.optional(),
});
export type SpaceInput = z.input<typeof spaceInputSchema>;

export const communityGroupInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Name the group")
    .max(communityLimits.groupName),
});

/** The order of groups and of the spaces in each (null: ungrouped). */
export const communityLayoutSchema = z.strictObject({
  groups: z.array(z.string().min(1).max(100)).max(communityLimits.groups),
  spaces: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(100),
        groupId: z.string().min(1).max(100).nullable(),
      }),
    )
    .max(communityLimits.spaces),
});
export type CommunityLayout = z.infer<typeof communityLayoutSchema>;

/* The community's address ------------------------------------------------ */

/** The editor-designed page every community address shows. */
export const communityPageSlug = "community/home";
export function isCommunityPageSlug(slug: string) {
  return slug === communityPageSlug;
}

export const defaultCommunityPath = "/community";
/** The community's address: "/community", or one to two parts like a page's. */
export const communityPathSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => `/${value.replace(/^\/+|\/+$/g, "")}`)
  .pipe(
    z
      .string()
      .max(80)
      .regex(
        new RegExp(`^/${segment}(?:/${segment})?$`),
        "Use lowercase letters, numbers and single hyphens, like /community",
      )
      .refine((value) => {
        const first = value.slice(1).split("/")[0] ?? "";
        return (
          first === "community" ||
          !(reservedPaths as readonly string[]).includes(first)
        );
      }, "The app already uses that address"),
  );

/** Hours a report waits for its space's moderators before admins hear. */
export const escalateHoursSchema = z
  .number()
  .int()
  .min(1, "At least an hour")
  .max(168, "A week at most");

export const communitySettingsSchema = z.object({
  path: communityPathSchema,
  /** Part A2: reports go to admins after this many hours unhandled. */
  escalateHours: escalateHoursSchema.default(24),
  /** Part A2: a new member's first post or reply waits for a moderator. */
  holdFirstPosts: z.boolean().default(false),
  /** PRD 124, part A: questions and approval before joining at all. */
  join: joinSettingsSchema.default(joinOff),
});
export type CommunitySettings = z.infer<typeof communitySettingsSchema>;
export const defaultCommunitySettings: CommunitySettings = {
  path: defaultCommunityPath,
  escalateHours: 24,
  holdFirstPosts: false,
  join: joinOff,
};
/** What Admin → Community saves: any of them, the rest kept. */
export const communitySettingsInputSchema = z.strictObject({
  path: communityPathSchema.optional(),
  escalateHours: escalateHoursSchema.optional(),
  holdFirstPosts: z.boolean().optional(),
  join: joinSettingsSchema.optional(),
});
export type CommunitySettingsInput = z.input<
  typeof communitySettingsInputSchema
>;

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * What a community address shows: the home feed, a space, a thread, the
 * member's notification settings or the moderation queue (part A2), and
 * the community's other pages (events, members, messages).
 */
export type CommunityView =
  | { view: "home" }
  | { view: "settings" }
  | { view: "moderation" }
  | { view: "events" }
  | { view: "event"; event: string }
  | { view: "members" }
  | { view: "leaderboard" }
  | { view: "messages" }
  | { view: "conversation"; conversation: string }
  | { view: "space"; space: string }
  | { view: "post"; space: string; post: string };
export const communityViewSchema = z.union([
  z.object({ view: z.literal("home") }),
  z.object({ view: z.literal("settings") }),
  z.object({ view: z.literal("moderation") }),
  // Events (part B): the calendar, and one event's page.
  z.object({ view: z.literal("events") }),
  z.object({ view: z.literal("event"), event: z.string() }),
  // The member directory and the leaderboard with its levels (part C).
  z.object({ view: z.literal("members") }),
  z.object({ view: z.literal("leaderboard") }),
  // Direct messages (PRD 118, part A): the inbox, and one conversation.
  z.object({ view: z.literal("messages") }),
  z.object({ view: z.literal("conversation"), conversation: z.string() }),
  z.object({ view: z.literal("space"), space: z.string() }),
  z.object({ view: z.literal("post"), space: z.string(), post: z.string() }),
]);

/** The community's own pages, at reserved slugs. */
const pageViews = [
  "settings",
  "moderation",
  "events",
  "members",
  "leaderboard",
  "messages",
] as const satisfies readonly (typeof reservedSpaceSlugs)[number][];
type PageView = (typeof pageViews)[number];
const isPageView = (slug: string): slug is PageView =>
  (pageViews as readonly string[]).includes(slug);

/** What an address (no query) shows under the community's base, or null. */
export function communityAddress(
  base: string,
  path: string,
): CommunityView | null {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  if (clean === base) return { view: "home" };
  if (!clean.startsWith(`${base}/`)) return null;
  const rest = clean.slice(base.length + 1).split("/");
  const [space, post, ...more] = rest;
  if (more.length || !space || !new RegExp(`^${segment}$`).test(space))
    return null;
  if (post === undefined)
    return isPageView(space) ? { view: space } : { view: "space", space };
  if (!new RegExp(`^${uuid}$`).test(post)) return null;
  // `events` and `messages` are reserved slugs: no space sits there.
  if (space === "events") return { view: "event", event: post };
  if (space === "messages") return { view: "conversation", conversation: post };
  return { view: "post", space, post };
}

export const communityHref = {
  home: (base: string) => base,
  settings: (base: string) => `${base}/settings`,
  moderation: (base: string) => `${base}/moderation`,
  events: (base: string) => `${base}/events`,
  event: (base: string, id: string) => `${base}/events/${id}`,
  members: (base: string) => `${base}/members`,
  leaderboard: (base: string) => `${base}/leaderboard`,
  messages: (base: string) => `${base}/messages`,
  /** The inbox with its new-message picker open. */
  newMessage: (base: string) => `${base}/messages?new=1`,
  conversation: (base: string, id: string) => `${base}/messages/${id}`,
  space: (base: string, space: string) => `${base}/${space}`,
  post: (base: string, space: string, post: string, reply?: string) =>
    `${base}/${space}/${post}${reply ? `#reply-${reply}` : ""}`,
};

/** What a community page response carries: the base and what it shows. */
export const siteCommunitySchema = z.object({
  path: z.string(),
  at: communityViewSchema,
});
export type SiteCommunity = z.infer<typeof siteCommunitySchema>;

/* Reactions ------------------------------------------------------------- */

export const reactionKeys = ["like", "love", "party", "idea", "laugh"] as const;
export const reactionKeySchema = z.enum(reactionKeys);
export type ReactionKey = z.infer<typeof reactionKeySchema>;
export const reactionEmoji: Record<ReactionKey, string> = {
  like: "👍",
  love: "❤️",
  party: "🎉",
  idea: "💡",
  laugh: "😂",
};
export const reactionLabels: Record<ReactionKey, string> = {
  like: "Thumbs up",
  love: "Heart",
  party: "Celebrate",
  idea: "Insightful",
  laugh: "Funny",
};

/* Mentions and bodies ---------------------------------------------------- */

/**
 * A mention is a link to `#member-<id>` whose text starts with "@": the
 * rich text editor keeps it as an ordinary link, and the site shows the
 * member's current name from the server, never the text typed.
 */
export const mentionPrefix = "#member-";
export const mentionHref = (userId: string) => `${mentionPrefix}${userId}`;
export const mentionMarkdown = (user: { id: string; name: string }) =>
  `[@${user.name.replace(/[[\]\\]/g, "")}](${mentionHref(user.id)})`;
const mentionPattern = /^#member-([A-Za-z0-9_-]{1,100})$/;
export function mentionedMemberId(href: string): string | null {
  return mentionPattern.exec(href)?.[1] ?? null;
}

type TreeNode = {
  type: string;
  url?: string;
  value?: string;
  children?: TreeNode[];
};
/** Every node in document order, without recursion: a deep body can't overflow the stack. */
function walkTree(root: TreeNode, visit: (node: TreeNode) => void) {
  const stack: TreeNode[] = [root];
  while (stack.length) {
    const node = stack.pop() as TreeNode;
    visit(node);
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--)
      stack.push(children[i] as TreeNode);
  }
}

/**
 * A body's tree, or null when it can't be read: the parser recurses, so
 * thousands of nested quotes overflow its stack (a RangeError).
 */
function bodyTree(markdown: string): ReturnType<typeof markdownTree> | null {
  try {
    return markdownTree(markdown);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

// What opens a quote or a list item at the start of a line, after up to
// three spaces: `>`, `-`, `*`, `+`, `1.` or `1)`.
const containerMark =
  /^[ \t]{0,3}(?:>|[-*+](?=[ \t]|$)|\d{1,9}[.)](?=[ \t]|$))[ \t]?/;
const thematicBreak = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/**
 * Whether any line opens more than `limit` quotes and list items before its
 * text (`> > > …`, `- - 1. …`), read line by line before parsing, so the
 * parser never sees a body nested thousands deep.
 */
function linesTooDeep(markdown: string, limit: number): boolean {
  for (const line of markdown.split("\n")) {
    let rest = line;
    let depth = 0;
    while (!thematicBreak.test(rest)) {
      const mark = containerMark.exec(rest);
      if (!mark) break;
      if (++depth > limit) return true;
      rest = rest.slice(mark[0].length);
    }
  }
  return false;
}

const fence = /^[ \t]{0,3}(`{3,}|~{3,})/;

/** How many `*`, `_` and `~` a body has outside its fenced code blocks. */
function formattingMarks(markdown: string): number {
  let marks = 0;
  let inCode = false;
  for (const line of markdown.split("\n")) {
    if (fence.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    for (const char of line)
      if (char === "*" || char === "_" || char === "~") marks++;
  }
  return marks;
}

/**
 * Whether quotes and lists sit more than `limit` inside each other, or any
 * node (formatting inside formatting too) more than four times that deep.
 */
function treeTooDeep(root: TreeNode, limit: number): boolean {
  const stack: [TreeNode, number, number][] = [[root, 0, 0]];
  while (stack.length) {
    const [node, above, level] = stack.pop() as [TreeNode, number, number];
    const depth =
      node.type === "blockquote" || node.type === "list" ? above + 1 : above;
    if (depth > limit || level > limit * 4) return true;
    for (const child of node.children ?? [])
      stack.push([child, depth, level + 1]);
  }
  return false;
}

/** The members a body mentions, each once, at most `communityLimits.mentions`. */
export function communityMentions(markdown: string): string[] {
  const found = new Set<string>();
  const tree = bodyTree(markdown);
  if (!tree) return [];
  walkTree(tree as TreeNode, (node) => {
    if (node.type !== "link" || !node.url) return;
    const id = mentionedMemberId(node.url);
    if (id) found.add(id);
  });
  return [...found].slice(0, communityLimits.mentions);
}

const tooDeep = `It can't be posted: it's nested too deeply. Quotes and lists go ${communityLimits.nesting} deep at most.`;

/**
 * Why a body can't be posted, or null: what the rich text editor writes,
 * with links to the site, https, mailto or tel (and mentions), images from
 * the media library or https, and quotes and lists at most
 * `communityLimits.nesting` deep (the site's renderer recurses too, and a
 * body thousands deep would crash the thread for everyone).
 */
/**
 * Whether a body is past the limits a parse can't survive (nesting, or
 * formatting marks), by a line scan alone: the browser asks before it
 * draws one, so a body saved before the limits never holds up a thread.
 */
export function communityBodyUnsafe(markdown: string): boolean {
  return (
    linesTooDeep(markdown, communityLimits.nesting) ||
    formattingMarks(markdown) > communityLimits.marks
  );
}

export function communityBodyProblem(
  markdown: string,
  /**
   * A comment's (PRD 101, part B): the short field's dialect plus code, so
   * no headings, images, tables or quotes.
   */
  { comment = false }: { comment?: boolean } = {},
): string | null {
  if (linesTooDeep(markdown, communityLimits.nesting)) return tooDeep;
  if (formattingMarks(markdown) > communityLimits.marks)
    return `It can't be posted: it has more than ${communityLimits.marks} formatting marks (*, _ and ~). Take some out, or put code in a code block.`;
  const tree = bodyTree(markdown);
  if (!tree || treeTooDeep(tree as TreeNode, communityLimits.nesting))
    return tooDeep;
  const issue = comment
    ? dialectIssue(markdown, [], tree, { compact: true, code: true })
    : dialectIssue(markdown, [2, 3], tree);
  if (issue) return `It can't be posted: it has ${issue}.`;
  let problem: string | null = null;
  walkTree(tree as TreeNode, (node) => {
    if (problem || !node.url) return;
    if (node.type === "image" && !isMarkdownImageSrc(node.url))
      problem = "Use an image you uploaded, or one at an https:// address.";
    else if (node.type === "link") {
      const why = markdownLinkProblem(node.url);
      if (why) problem = why;
    }
  });
  return problem;
}

/** The first words of a body as plain text, for cards, the bell and search. */
export function communityExcerpt(markdown: string, max = 220): string {
  const parts: string[] = [];
  const tree = bodyTree(markdown);
  if (!tree) return "";
  walkTree(tree as TreeNode, (node) => {
    if ((node.type === "text" || node.type === "inlineCode") && node.value)
      parts.push(node.value);
    else if (node.type === "break" || node.type === "paragraph")
      parts.push(" ");
  });
  const flat = parts.join("").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/* Posts ----------------------------------------------------------------- */

const bodySchema = z
  .string()
  .max(communityLimits.body, "That's longer than a post can be")
  .refine((value) => value.trim().length > 0, "Write something first")
  .superRefine((value, ctx) => {
    const problem = communityBodyProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/** An https address to preview under the post. */
export const communityLinkInputSchema = z
  .string()
  .trim()
  .max(1000)
  .regex(/^https:\/\/[^\s/?#]+\.[^\s/?#]+\S*$/i, "Use an https:// address");

export const communityPostInputSchema = z.strictObject({
  title: z.string().trim().max(communityLimits.title).default(""),
  body: bodySchema,
  link: communityLinkInputSchema.nullable().default(null),
  question: z.boolean().default(false),
  /** A poll under the post (PRD 120); replies can't have one. */
  poll: pollInputSchema.nullable().default(null),
});
export type CommunityPostInput = z.input<typeof communityPostInputSchema>;

export const communityPostEditSchema = z.strictObject({
  title: z.string().trim().max(communityLimits.title).optional(),
  body: bodySchema,
  link: communityLinkInputSchema.nullable().optional(),
});
export type CommunityPostEdit = z.input<typeof communityPostEditSchema>;

export const communityReplyInputSchema = z.strictObject({
  body: bodySchema,
  /** The reply being quoted, in the same thread. */
  quoteId: z.string().uuid().nullable().default(null),
});
export type CommunityReplyInput = z.input<typeof communityReplyInputSchema>;

export const communityMoveSchema = z.strictObject({
  spaceId: z.string().min(1).max(100),
});

export const communityLinkSchema = z.object({
  url: z.string(),
  /** The address's host, shown when nothing else could be read. */
  site: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
});
export type CommunityLink = z.infer<typeof communityLinkSchema>;

export const communityAuthorSchema = z.object({
  /** Null once the account is deleted ("Former member"). */
  id: z.string().nullable(),
  name: z.string(),
  image: z.string().nullable(),
  /** An admin or a moderator of this space, shown as a badge. */
  role: z.enum(["admin", "moderator", "member"]),
  /**
   * Their profile's page (PRD 101, part A2), when the viewer may open it.
   * With a profile, `name` and `image` are the profile's, as it allows.
   */
  path: z.string().nullable().optional(),
  /** Their community level (part C), 1 to 9; absent for a former member. */
  level: z.number().int().min(1).max(communityLevelCount).optional(),
});
export type CommunityAuthor = z.infer<typeof communityAuthorSchema>;

export const reactionCountSchema = z.object({
  key: reactionKeySchema,
  count: z.number().int(),
  mine: z.boolean(),
});
export type ReactionCount = z.infer<typeof reactionCountSchema>;

/** What the viewer may do to a post or reply. */
const canSchema = z.object({
  edit: z.boolean(),
  delete: z.boolean(),
  moderate: z.boolean(),
});

/** Moderators see hidden and deleted posts, marked; nobody else does. */
const removedSchema = z
  .object({
    /**
     * Held (part A2): a new member's first post or reply waiting for a
     * moderator, shown so to its author and the space's moderators only.
     */
    kind: z.enum(["hidden", "deleted", "held"]),
    at: z.string(),
    /** For deleted ones: the last day a moderator can restore it. */
    restoreUntil: z.string().nullable(),
  })
  .nullable();

export const communitySpaceRefSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  emoji: z.string(),
});

export const communityPostSchema = z.object({
  id: z.string(),
  space: communitySpaceRefSchema,
  author: communityAuthorSchema,
  title: z.string(),
  excerpt: z.string(),
  /** The first image in the body, for the card. */
  image: z.string().nullable(),
  question: z.boolean(),
  answered: z.boolean(),
  pinned: z.boolean(),
  closed: z.boolean(),
  createdAt: z.string(),
  /** The last reply, or the post itself. */
  activityAt: z.string(),
  replies: z.number().int(),
  reactions: z.array(reactionCountSchema),
  /** Something here the viewer hasn't read. */
  unread: z.boolean(),
  /** Posted since the viewer's last visit. */
  fresh: z.boolean(),
  removed: removedSchema,
  /** It has a poll (PRD 120). */
  poll: z.boolean(),
});
export type CommunityPost = z.infer<typeof communityPostSchema>;

/** Names for the mentions a body holds, by member id. */
const namesSchema = z.record(z.string(), z.string());

export const communityReplySchema = z.object({
  id: z.string(),
  author: communityAuthorSchema,
  body: z.string(),
  quote: z
    .object({
      id: z.string(),
      author: z.string(),
      excerpt: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  reactions: z.array(reactionCountSchema),
  answer: z.boolean(),
  /** Written after the viewer last opened the thread. */
  unread: z.boolean(),
  can: canSchema,
  removed: removedSchema,
});
export type CommunityReply = z.infer<typeof communityReplySchema>;

export const communityThreadSchema = z.object({
  post: communityPostSchema.extend({
    body: z.string(),
    link: communityLinkSchema.nullable(),
    editedAt: z.string().nullable(),
    answerId: z.string().nullable(),
    can: canSchema.extend({
      reply: z.boolean(),
      /** Mark a reply as the answer: the author or a moderator, on a question. */
      answer: z.boolean(),
    }),
  }),
  replies: z.array(communityReplySchema),
  names: namesSchema,
  /** Why the viewer can't reply, when they can't. */
  replyNote: z.string().nullable(),
  /** The post's poll as this reader sees it (PRD 120). */
  poll: pollViewSchema.nullable(),
});
export type CommunityThread = z.infer<typeof communityThreadSchema>;

export const spaceCardSchema = communitySpaceRefSchema.extend({
  description: z.string(),
  type: spaceTypeSchema,
  groupId: z.string().nullable(),
  open: z.boolean(),
  /** What unlocks it, when it's locked. */
  lock: z.string().nullable(),
  /** Whether the viewer may start a post here. */
  canPost: z.boolean(),
  /** Why they can't post, reply or react here when they're muted. */
  postNote: z.string().nullable(),
  moderator: z.boolean(),
  /** Posts with something the viewer hasn't read. */
  unread: z.number().int(),
  /** Seconds a member waits between posts and replies here; 0 is off. */
  slowModeSeconds: z.number().int(),
  /**
   * PRD 124, part A: the space's questions and their request, when its
   * rule lets them in but it asks for approval and they're not in yet.
   */
  join: joinStateSchema.nullable(),
});
export type SpaceCard = z.infer<typeof spaceCardSchema>;

export const communityOverviewSchema = z.object({
  path: z.string(),
  signedIn: z.boolean(),
  /** Read-only accounts (the demo) can look but not post. */
  readOnly: z.boolean(),
  groups: z.array(z.object({ id: z.string(), name: z.string() })),
  spaces: z.array(spaceCardSchema),
  /** Posts since the viewer's last visit, across the spaces they can read. */
  freshCount: z.number().int(),
  /**
   * Reports and held posts waiting in the spaces the viewer moderates
   * (part A2); null for someone who moderates nowhere.
   */
  queue: z.number().int().nullable(),
  /** When the viewer's last visit ended, if they've visited before. */
  lastVisitAt: z.string().nullable(),
  /**
   * PRD 124, part A: the community's questions and their request, while
   * the community asks for approval and they're not in yet. Every space is
   * locked to them until then.
   */
  join: joinStateSchema.nullable(),
});
export type CommunityOverview = z.infer<typeof communityOverviewSchema>;

export const communityFeedQuerySchema = z.object({
  space: spaceSlugSchema.optional(),
  /** Load the posts after this cursor (from the last page). */
  cursor: z.string().max(200).optional(),
});

export const communityFeedSchema = z.object({
  posts: z.array(communityPostSchema),
  /** Pinned posts, first in a space; empty in the home feed. */
  pinned: z.array(communityPostSchema),
  next: z.string().nullable(),
});
export type CommunityFeed = z.infer<typeof communityFeedSchema>;

/* Chat spaces (PRD 118, part B) ----------------------------------------- */

export const communityChatQuerySchema = z.object({
  /** Load the messages before this cursor (from `older`). */
  before: z.string().max(200).optional(),
});

/**
 * A message in a chat space: a top-level post with no title or link. Its
 * thread is the post's replies, opened at the post's own address.
 */
export const communityChatMessageSchema = z.object({
  id: z.string(),
  author: communityAuthorSchema,
  body: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  reactions: z.array(reactionCountSchema),
  /** Replies in its thread that the viewer can see. */
  replies: z.number().int(),
  /** When its thread last had a reply. */
  lastReplyAt: z.string().nullable(),
  pinned: z.boolean(),
  closed: z.boolean(),
  removed: removedSchema,
  can: canSchema.extend({ reply: z.boolean() }),
});
export type CommunityChatMessage = z.infer<typeof communityChatMessageSchema>;

export const communityChatSchema = z.object({
  /** Oldest first: the newest is at the bottom. */
  messages: z.array(communityChatMessageSchema),
  /** Pinned messages, on the first page only. */
  pinned: z.array(communityChatMessageSchema),
  /** The cursor for the messages before these, or null at the start. */
  older: z.string().nullable(),
  names: namesSchema,
  /** When the viewer last read the chat, for the "New" line. */
  readAt: z.string().nullable(),
  /** Why the viewer can't write here, when they can't. */
  note: z.string().nullable(),
});
export type CommunityChat = z.infer<typeof communityChatSchema>;

export const communitySearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(communityLimits.search),
});
export const communitySearchHitSchema = z.object({
  postId: z.string(),
  /** Set when the match is a reply. */
  replyId: z.string().nullable(),
  space: communitySpaceRefSchema,
  title: z.string(),
  excerpt: z.string(),
  author: z.string(),
  /** Its author is someone the demo seed made up: labelled Sample data. */
  sample: z.boolean().optional(),
  createdAt: z.string(),
});
export type CommunitySearchHit = z.infer<typeof communitySearchHitSchema>;
export const communitySearchSchema = z.object({
  hits: z.array(communitySearchHitSchema),
  /** More matched than are shown. */
  more: z.boolean(),
});
export type CommunitySearch = z.infer<typeof communitySearchSchema>;

export const communityReactorsSchema = z.object({
  reactions: z.array(
    z.object({
      key: reactionKeySchema,
      count: z.number().int(),
      people: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
});
export type CommunityReactors = z.infer<typeof communityReactorsSchema>;

export const communityVersionSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  /** When this text was replaced by the next. */
  replacedAt: z.string(),
});
export const communityHistorySchema = z.object({
  versions: z.array(communityVersionSchema),
  current: z.object({ title: z.string(), body: z.string() }),
});
export type CommunityHistory = z.infer<typeof communityHistorySchema>;

export const communityMentionCandidatesSchema = z.object({
  people: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const communityImageSchema = z.object({
  src: z.string(),
  alt: z.string(),
});

/* Notifications ---------------------------------------------------------- */

/**
 * What the bell holds: replies, mentions and reactions (part A1); new posts
 * in a space the member follows, and what moderators did about their post
 * or report (part A2). Instant emails send the same rows (`emailedAt`).
 */
export const communityNotificationKinds = [
  "reply",
  "mention",
  "reaction",
  "post",
  "outcome",
  "event",
  // PRD 124, part A: a request to join, approved or declined.
  "join",
] as const;
export const communityNotificationKindSchema = z.enum(
  communityNotificationKinds,
);
export type CommunityNotificationKind = z.infer<
  typeof communityNotificationKindSchema
>;

/** What a moderation outcome notification says happened. */
export const communityOutcomes = [
  "hidden",
  "deleted",
  "approved",
  "declined",
  "report_acted",
  "report_dismissed",
] as const;
export type CommunityOutcome = (typeof communityOutcomes)[number];

/**
 * What an event notification (part B) is about, for someone who said
 * they're going or might: its reminders a day and an hour before, a place
 * opening for them on the waitlist, and it being cancelled or moved.
 */
export const communityEventNotices = [
  "day",
  "hour",
  "promoted",
  "cancelled",
  "moved",
] as const;
export type CommunityEventNotice = (typeof communityEventNotices)[number];

export const communityNotificationSchema = z.object({
  id: z.string(),
  kind: communityNotificationKindSchema,
  /**
   * An outcome's: what was done; an event's: what it's about; a join's
   * (PRD 124): approved or declined.
   */
  detail: z
    .enum([...communityOutcomes, ...communityEventNotices, ...joinOutcomes])
    .nullable(),
  /** The space's name, for "posted in Questions". */
  space: z.string(),
  /** Who did it: the latest first, at most three names. */
  actors: z.array(z.string()),
  /** How many people in all (reactions are grouped). */
  count: z.number().int(),
  /** The post's title, or the start of its text. */
  title: z.string(),
  excerpt: z.string(),
  href: z.string(),
  read: z.boolean(),
  at: z.string(),
});
export type CommunityNotification = z.infer<typeof communityNotificationSchema>;

export const communityNotificationsSchema = z.object({
  notifications: z.array(communityNotificationSchema),
  unread: z.number().int(),
  /** The member's notification settings page (part A2). */
  settings: z.string(),
});
export type CommunityNotifications = z.infer<
  typeof communityNotificationsSchema
>;

export const communityNotificationCountSchema = z.object({
  unread: z.number().int(),
  /** Whether the member can read any space: the bell shows only then. */
  active: z.boolean(),
  /** The community's address, when active (the phone tab bar's, part D). */
  path: z.string().optional(),
  /** Unread direct messages (PRD 118, part A). */
  messages: z.number().int().default(0),
});

export const communityNotificationsReadSchema = z.strictObject({
  /** These ones, or every one when left out. */
  ids: z.array(z.string().min(1).max(100)).max(100).optional(),
});

const outcomeSentences: Record<CommunityOutcome, string> = {
  hidden: "A moderator hid your post",
  deleted: "A moderator removed your post",
  approved: "A moderator approved your post",
  declined: "A moderator didn't approve your post",
  report_acted: "A moderator acted on your report",
  report_dismissed: "A moderator checked your report and left the post up",
};

const eventSentences: Record<CommunityEventNotice, string> = {
  day: "An event you're going to starts within a day",
  hour: "An event you're going to starts within the hour",
  promoted: "A place opened up: you're going",
  cancelled: "An event you were going to is cancelled",
  moved: "An event you're going to has a new time",
};

/** One line for a notification: "Ana and 2 others reacted to your post". */
export function communityNotificationSentence(
  notification: Pick<CommunityNotification, "kind" | "actors" | "count"> &
    Partial<Pick<CommunityNotification, "detail" | "space">>,
): string {
  if (notification.kind === "outcome")
    return outcomeSentences[
      (notification.detail as CommunityOutcome | null) ?? "hidden"
    ];
  if (notification.kind === "event")
    return eventSentences[
      (notification.detail as CommunityEventNotice | null) ?? "day"
    ];
  if (notification.kind === "join") {
    const it = notification.space ? notification.space : "the community";
    return notification.detail === "join_approved"
      ? `You're in: your request to join ${it} was approved`
      : `Your request to join ${it} wasn't approved`;
  }
  const [first = "Someone", second] = notification.actors;
  const others = notification.count - 1;
  const who =
    others <= 0
      ? first
      : others === 1 && second
        ? `${first} and ${second}`
        : `${first} and ${others} ${others === 1 ? "other" : "others"}`;
  if (notification.kind === "mention") return `${who} mentioned you`;
  if (notification.kind === "reply") return `${who} replied to you`;
  if (notification.kind === "post")
    return notification.space
      ? `${who} posted in ${notification.space}`
      : `${who} posted`;
  return `${who} reacted to your post`;
}

/* Web push (part D) ------------------------------------------------------ */

/**
 * Whether this site sends web push, and the public (VAPID) key a browser
 * subscribes with. Off until the server has its VAPID keys: the app then
 * says notifications on this device aren't set up.
 */
export const communityPushKeySchema = z.object({
  enabled: z.boolean(),
  publicKey: z.string().nullable(),
});
export type CommunityPushKey = z.infer<typeof communityPushKeySchema>;

/** What a member reads while the site has no VAPID keys yet. */
export const communityPushOffText =
  "Notifications on your devices aren't set up on this site yet. You'll still see them in the bell.";

/**
 * The push services a browser's subscription may point at: Chrome's and
 * Android's (FCM), Firefox's, Safari's and Edge's. The server posts to
 * the endpoint, so anything else (another host, plain http, a port, a
 * login in the address) is refused rather than fetched.
 */
const pushHosts = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

/** Whether `endpoint` is a known push service's https address. */
export function communityPushEndpointOk(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    pushHosts.some((host) => host.test(url.hostname))
  );
}

const base64url = /^[A-Za-z0-9_-]+={0,2}$/;

/** A browser's push subscription, as `PushSubscription.toJSON()` gives it. */
export const communityPushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(1000)
    .refine(communityPushEndpointOk, "Use a browser's push service address"),
  keys: z.object({
    // An uncompressed P-256 point (65 bytes) and a 16-byte secret.
    p256dh: z.string().regex(base64url).min(86).max(90),
    auth: z.string().regex(base64url).min(22).max(26),
  }),
});
export type CommunityPushSubscription = z.infer<
  typeof communityPushSubscriptionSchema
>;

export const communityPushRemoveSchema = z.strictObject({
  endpoint: z.string().min(1).max(1000),
});

/* Admin ----------------------------------------------------------------- */

/** Someone banned from the community (part A2). */
export const communityBanSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  reason: z.string(),
  createdAt: z.string(),
});
export type CommunityBan = z.infer<typeof communityBanSchema>;

/** A post an agent drafted, waiting for an admin (part A2). */
export const communityDraftSchema = z.object({
  id: z.string(),
  space: communitySpaceRefSchema,
  title: z.string(),
  body: z.string(),
  question: z.boolean(),
  poll: pollSchema.nullable(),
  /** Whose agent drafted it. */
  author: z.string().nullable(),
  createdAt: z.string(),
});
export type CommunityDraft = z.infer<typeof communityDraftSchema>;

export const adminSpaceSchema = communitySpaceRefSchema.extend({
  description: z.string(),
  type: spaceTypeSchema,
  access: spaceAccessSchema.nullable(),
  accessSentence: z.string(),
  groupId: z.string().nullable(),
  position: z.number().int(),
  posts: z.number().int(),
  slowModeSeconds: z.number().int(),
  /** PRD 124, part A: questions and approval first. */
  join: joinSettingsSchema,
});
export type AdminSpace = z.infer<typeof adminSpaceSchema>;

export const communityModeratorSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  /** Null: every space. */
  spaceId: z.string().nullable(),
  createdAt: z.string(),
});
export type CommunityModerator = z.infer<typeof communityModeratorSchema>;

export const communityModeratorInputSchema = z.strictObject({
  email: z.string().trim().toLowerCase().email("Use an account's email"),
  /** Null for every space. */
  spaceId: z.string().min(1).max(100).nullable(),
});

export const adminCommunitySchema = z.object({
  settings: communitySettingsSchema,
  groups: z.array(
    z.object({ id: z.string(), name: z.string(), position: z.number() }),
  ),
  spaces: z.array(adminSpaceSchema),
  moderators: z.array(communityModeratorSchema),
  courses: z.array(z.object({ id: z.string(), title: z.string() })),
  /** Whether the community's page is on the site yet. */
  page: z.enum(["missing", "draft", "published"]),
  /** Part A2: people banned, agents' drafts and the reports waiting. */
  bans: z.array(communityBanSchema),
  drafts: z.array(communityDraftSchema),
  reports: z.object({
    open: z.number().int(),
    /** Open past `escalateHours`, or in a space with no moderator of its own. */
    escalated: z.number().int(),
    held: z.number().int(),
    /** PRD 124, part A: requests to join waiting for a decision. */
    joins: z.number().int(),
  }),
});
export type AdminCommunity = z.infer<typeof adminCommunitySchema>;

/* Part A2: a member's settings ------------------------------------------- */

/** The digest: each day or week (members' home chooses), or never. */
export const communityDigestChoices = ["daily", "weekly", "off"] as const;
export type CommunityDigest = (typeof communityDigestChoices)[number];
export const communityDigestLabels: Record<CommunityDigest, string> = {
  daily: "Every day",
  weekly: "Every week",
  off: "Never",
};

/**
 * What a member hears from one space, in the app and by email: everything
 * (new posts too), only what's about them (replies and mentions), or
 * nothing. Unset is "mentions" for both.
 */
export const communityNoticeLevels = ["all", "mentions", "none"] as const;
export type CommunityNoticeLevel = (typeof communityNoticeLevels)[number];
export const communityNoticeLevelSchema = z.enum(communityNoticeLevels);
export const communityNoticeLabels: Record<CommunityNoticeLevel, string> = {
  all: "New posts, replies and mentions",
  mentions: "Replies and mentions",
  none: "Nothing",
};

export const communityEmailSettingsSchema = z.strictObject({
  digest: z.enum(communityDigestChoices),
  /** An email for each @mention, unless a space says nothing. */
  mentionEmails: z.boolean(),
  /** An email for each reply to their post or quoting them. */
  replyEmails: z.boolean(),
  /** Reminders and changes for events they're going to (part B). */
  eventEmails: z.boolean(),
  /**
   * Unread direct messages, batched into one email after a while (PRD 118,
   * part A). No default here: a save of other settings, parsed with
   * `.partial()`, would take it and turn these back on.
   */
  messageEmails: z.boolean(),
});
export type CommunityEmailSettings = z.infer<
  typeof communityEmailSettingsSchema
>;
export const defaultCommunityEmailSettings: CommunityEmailSettings = {
  digest: "weekly",
  mentionEmails: true,
  replyEmails: true,
  eventEmails: true,
  messageEmails: true,
};

export const communitySpacePreferenceSchema = communitySpaceRefSchema.extend({
  app: communityNoticeLevelSchema,
  email: communityNoticeLevelSchema,
});
export type CommunitySpacePreference = z.infer<
  typeof communitySpacePreferenceSchema
>;

export const communityPreferencesSchema = z.object({
  /** Where the community lives, for links to its settings. */
  path: z.string(),
  /** A read-only account sees its settings but can't change them. */
  readOnly: z.boolean(),
  email: communityEmailSettingsSchema,
  /** The spaces they can read, each with its setting. */
  spaces: z.array(communitySpacePreferenceSchema),
  /** Whether the site sends email at all (a provider is set up). */
  sending: z.boolean(),
  /** Their address bounced or complained, so nothing is sent to it. */
  suppressed: z.boolean(),
});
export type CommunityPreferences = z.infer<typeof communityPreferencesSchema>;

export const communityPreferencesInputSchema = z.strictObject({
  email: communityEmailSettingsSchema.partial().optional(),
  spaces: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(100),
        app: communityNoticeLevelSchema.optional(),
        email: communityNoticeLevelSchema.optional(),
      }),
    )
    .max(communityLimits.spaces)
    .optional(),
});
export type CommunityPreferencesInput = z.input<
  typeof communityPreferencesInputSchema
>;

/**
 * What an email's one-click link turns off: the digest, mention or reply
 * emails, event reminders (part B), one space's new-post emails
 * (`space:<id>`), or emails about comments on the lessons and posts a member
 * teaches or wrote (`comments`, PRD 101 part B). A reply to a comment is a
 * reply.
 */
/** What each topic's one-click link turns off; a space's is its own. */
export const communityEmailTopicOff = {
  digest: { digest: "off" },
  mention: { mentionEmails: false },
  reply: { replyEmails: false },
  events: { eventEmails: false },
  // Comments on lessons and posts (PRD 101, part B), set on their own.
  comments: { commentEmails: false },
  // Unread direct messages (PRD 118, part A).
  messages: { messageEmails: false },
} as const;
export const communityEmailTopicSchema = z
  .string()
  .regex(
    new RegExp(
      `^(?:${Object.keys(communityEmailTopicOff).join("|")}|space:[A-Za-z0-9_-]{1,100})$`,
    ),
  );
export type CommunityEmailTopic = z.infer<typeof communityEmailTopicSchema>;
/** What turning a topic off means, for the page the link opens. */
export function communityEmailTopicSentence(
  topic: CommunityEmailTopic,
  spaceName?: string | null,
): string {
  if (topic === "digest") return "the community digest";
  if (topic === "mention") return "emails when someone mentions you";
  if (topic === "reply") return "emails when someone replies to you";
  if (topic === "comments")
    return "emails about comments on your lessons and posts";
  if (topic === "events") return "event reminders and changes";
  if (topic === "messages") return "emails about unread messages";
  return spaceName
    ? `emails about new posts in ${spaceName}`
    : "emails about new posts in that space";
}

export const communityUnsubscribeSchema = z.object({
  /** What it turned off, as a phrase: "the community digest". */
  turnedOff: z.string(),
  /** The member's settings page, to change it back (after signing in). */
  settings: z.string(),
});

/* Part A2: reports, the queue, mutes and bans ---------------------------- */

export const communityReportReasons = [
  "spam",
  "harassment",
  "off_topic",
  "other",
] as const;
export type CommunityReportReason = (typeof communityReportReasons)[number];
export const communityReportReasonLabels: Record<
  CommunityReportReason,
  string
> = {
  spam: "Spam or a scam",
  harassment: "Harassment or hate",
  off_topic: "Off topic for this space",
  other: "Something else",
};

export const communityReportLimits = {
  note: 500,
  /** Reports one member can make an hour. */
  perHour: 20,
} as const;

export const communityReportInputSchema = z.strictObject({
  reason: z.enum(communityReportReasons),
  note: z.string().trim().max(communityReportLimits.note).default(""),
});
export type CommunityReportInput = z.input<typeof communityReportInputSchema>;

/** What a moderator does about a reported post: leave it up, hide or delete it. */
export const communityResolutions = ["dismiss", "hide", "delete"] as const;
export type CommunityResolution = (typeof communityResolutions)[number];
export const communityResolveInputSchema = z.strictObject({
  action: z.enum(communityResolutions),
});

export const communityQueueItemSchema = z.object({
  /** A reported post or reply, or one held for approval. */
  kind: z.enum(["report", "held"]),
  post: z.object({
    id: z.string(),
    /** The thread's post: itself, or the post a reply is in. */
    threadId: z.string(),
    reply: z.boolean(),
    href: z.string(),
    space: communitySpaceRefSchema,
    title: z.string(),
    body: z.string(),
    author: communityAuthorSchema.pick({ id: true, name: true, role: true }),
    createdAt: z.string(),
    removed: removedSchema,
  }),
  /** For a report: who said what, grouped per post. */
  reports: z
    .object({
      count: z.number().int(),
      reasons: z.array(
        z.object({
          reason: z.enum(communityReportReasons),
          count: z.number().int(),
        }),
      ),
      notes: z.array(z.string()),
      firstAt: z.string(),
      /**
       * Sent to admins: it waited longer than the community allows, or the
       * space has no moderator of its own.
       */
      escalated: z.boolean(),
    })
    .nullable(),
});
export type CommunityQueueItem = z.infer<typeof communityQueueItemSchema>;

export const communityMuteSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  /** Null: every space. */
  space: communitySpaceRefSchema.nullable(),
  /** Null: until a moderator unmutes them. */
  until: z.string().nullable(),
  reason: z.string(),
  createdAt: z.string(),
});
export type CommunityMute = z.infer<typeof communityMuteSchema>;

export const communityQueueSchema = z.object({
  items: z.array(communityQueueItemSchema),
  /** PRD 124, part A: requests to join the community or a space they decide. */
  joins: z.array(joinRequestSchema),
  mutes: z.array(communityMuteSchema),
  /** The spaces this person moderates, to mute someone in. */
  spaces: z.array(communitySpaceRefSchema),
  /** Whether they can mute in every space at once (and ban, as an admin). */
  everywhere: z.boolean(),
  admin: z.boolean(),
});
export type CommunityQueue = z.infer<typeof communityQueueSchema>;

/** How long a mute lasts, in days; null is until unmuted. */
export const communityMuteDays = [1, 3, 7, 30] as const;
export const communityMuteInputSchema = z.strictObject({
  userId: z.string().min(1).max(100),
  /** Null: every space (a moderator of every space, or an admin). */
  spaceId: z.string().min(1).max(100).nullable(),
  days: z
    .number()
    .int()
    .refine(
      (value) => (communityMuteDays as readonly number[]).includes(value),
      "Choose how long",
    )
    .nullable(),
  reason: z.string().trim().max(300).default(""),
});
export type CommunityMuteInput = z.input<typeof communityMuteInputSchema>;

/** Why a muted member can't post: "You're muted in Questions until 4 Dec." */
export function communityMuteNote(
  spaceName: string | null,
  until: string | null,
): string {
  const where = spaceName ? `in ${spaceName}` : "in this community";
  if (!until) return `A moderator muted you ${where}. You can still read.`;
  const day = new Date(until).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return `A moderator muted you ${where} until ${day}. You can still read.`;
}

export const communityBanInputSchema = z
  .strictObject({
    /** From the queue: the author's account. */
    userId: z.string().min(1).max(100).optional(),
    /** From Admin → Community: an account's email. */
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Use an account's email")
      .optional(),
    reason: z.string().trim().max(300).default(""),
  })
  .refine((value) => !!value.userId !== !!value.email, {
    message: "Choose who to ban",
    path: ["email"],
  });

/* Part A2: agents' drafts ------------------------------------------------ */

export const communityDraftInputSchema = z.strictObject({
  space: spaceSlugSchema,
  title: z.string().trim().max(communityLimits.title).default(""),
  body: bodySchema,
  question: z.boolean().default(false),
  poll: pollInputSchema.nullable().default(null),
});
export type CommunityDraftInput = z.input<typeof communityDraftInputSchema>;

/* Part A2: the digest and analytics ------------------------------------- */

/** One post in a digest or an agent's summary of the week. */
export const communityDigestPostSchema = z.object({
  id: z.string(),
  space: z.string(),
  title: z.string(),
  excerpt: z.string(),
  author: z.string(),
  replies: z.number().int(),
  reactions: z.number().int(),
  href: z.string(),
});
export type CommunityDigestPost = z.infer<typeof communityDigestPostSchema>;

export const communityWeekSchema = z.object({
  from: z.string(),
  to: z.string(),
  posts: z.number().int(),
  replies: z.number().int(),
  /** Members who posted, replied or reacted. */
  active: z.number().int(),
  /** Their first post or reply this week. */
  newVoices: z.number().int(),
  top: z.array(communityDigestPostSchema),
  open: z.object({ reports: z.number().int(), held: z.number().int() }),
});
export type CommunityWeek = z.infer<typeof communityWeekSchema>;

export const communityAnalyticsSchema = z.object({
  /** The last 12 weeks, oldest first, each starting on a Monday (UTC). */
  weeks: z.array(
    z.object({
      week: z.string(),
      active: z.number().int(),
      posts: z.number().int(),
      replies: z.number().int(),
    }),
  ),
  /**
   * Members who joined 8 to 1 weeks ago, and how many of them posted,
   * replied or reacted in their first seven days.
   */
  firstWeek: z.object({
    joined: z.number().int(),
    active: z.number().int(),
  }),
  /**
   * Paying organisations over the last 90 days, split by whether any of
   * their members took part in the community then: how many there were,
   * how many ended their subscription, and what they paid (per currency).
   */
  retention: z.object({
    days: z.number().int(),
    active: z.object({
      subscribers: z.number().int(),
      churned: z.number().int(),
    }),
    quiet: z.object({
      subscribers: z.number().int(),
      churned: z.number().int(),
    }),
    revenue: z.array(
      z.object({
        currency: z.string(),
        active: z.number().int(),
        quiet: z.number().int(),
      }),
    ),
  }),
});
export type CommunityAnalytics = z.infer<typeof communityAnalyticsSchema>;
