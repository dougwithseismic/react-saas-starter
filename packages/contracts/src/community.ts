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
  dialectIssue,
  isMarkdownImageSrc,
  markdownLinkProblem,
  markdownTree,
} from "./markdown.js";
import {
  type AccessViewer,
  accessRuleSchema,
  passes,
  ruleSentence,
  whyLockedText,
} from "./paywalls.js";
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
 * moderators post; members reply) and course (for a PRD 99 course's
 * students). Events arrive with part B.
 */
export const spaceTypes = ["discussion", "announcements", "course"] as const;
export const spaceTypeSchema = z.enum(spaceTypes);
export type SpaceType = z.infer<typeof spaceTypeSchema>;
export const spaceTypeLabels: Record<SpaceType, string> = {
  discussion: "Discussion",
  announcements: "Announcements",
  course: "Course",
};

/**
 * Who can read a space: everyone signed in, these plans or a feature (PRD
 * 94's rules, written the same), or the students of a course. Part C adds
 * `{ level }` here and in `spaceOpens`.
 */
export const spaceAccessSchema = z
  .union([
    ...accessRuleSchema.options,
    z.strictObject({ course: z.string().trim().min(1).max(100) }),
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
  return ruleSentence(access);
}

const segment = "[a-z0-9]+(?:-[a-z0-9]+)*";
/**
 * Addresses inside the community that later parts use, so no space takes
 * them: events (part B), the member directory and leaderboard (part C).
 */
export const reservedSpaceSlugs = [
  "events",
  "members",
  "leaderboard",
  "search",
  "notifications",
  "settings",
  "new",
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

export const communitySettingsSchema = z.object({
  path: communityPathSchema,
});
export type CommunitySettings = z.infer<typeof communitySettingsSchema>;
export const defaultCommunitySettings: CommunitySettings = {
  path: defaultCommunityPath,
};

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** What a community address shows: the home feed, a space or a thread. */
export type CommunityView =
  | { view: "home" }
  | { view: "space"; space: string }
  | { view: "post"; space: string; post: string };
export const communityViewSchema = z.union([
  z.object({ view: z.literal("home") }),
  z.object({ view: z.literal("space"), space: z.string() }),
  z.object({ view: z.literal("post"), space: z.string(), post: z.string() }),
]);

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
  if (post === undefined) return { view: "space", space };
  return new RegExp(`^${uuid}$`).test(post)
    ? { view: "post", space, post }
    : null;
}

export const communityHref = {
  home: (base: string) => base,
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

export function communityBodyProblem(markdown: string): string | null {
  if (linesTooDeep(markdown, communityLimits.nesting)) return tooDeep;
  if (formattingMarks(markdown) > communityLimits.marks)
    return `It can't be posted: it has more than ${communityLimits.marks} formatting marks (*, _ and ~). Take some out, or put code in a code block.`;
  const tree = bodyTree(markdown);
  if (!tree || treeTooDeep(tree as TreeNode, communityLimits.nesting))
    return tooDeep;
  const issue = dialectIssue(markdown, [2, 3], tree);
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
    kind: z.enum(["hidden", "deleted"]),
    at: z.string(),
    /** For deleted ones: the last day a moderator can restore it. */
    restoreUntil: z.string().nullable(),
  })
  .nullable();

const communitySpaceRefSchema = z.object({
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
  moderator: z.boolean(),
  /** Posts with something the viewer hasn't read. */
  unread: z.number().int(),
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
  /** When the viewer's last visit ended, if they've visited before. */
  lastVisitAt: z.string().nullable(),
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
 * What the bell holds in part A1. Part A2 sends the same rows by email and
 * in the digest (each row has `emailedAt`), and adds per-space settings.
 */
export const communityNotificationKinds = [
  "reply",
  "mention",
  "reaction",
] as const;
export const communityNotificationKindSchema = z.enum(
  communityNotificationKinds,
);
export type CommunityNotificationKind = z.infer<
  typeof communityNotificationKindSchema
>;

export const communityNotificationSchema = z.object({
  id: z.string(),
  kind: communityNotificationKindSchema,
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
});
export type CommunityNotifications = z.infer<
  typeof communityNotificationsSchema
>;

export const communityNotificationCountSchema = z.object({
  unread: z.number().int(),
  /** Whether the member can read any space: the bell shows only then. */
  active: z.boolean(),
});

export const communityNotificationsReadSchema = z.strictObject({
  /** These ones, or every one when left out. */
  ids: z.array(z.string().min(1).max(100)).max(100).optional(),
});

/** One line for a notification: "Ana and 2 others reacted to your post". */
export function communityNotificationSentence(
  notification: Pick<CommunityNotification, "kind" | "actors" | "count">,
): string {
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
  return `${who} reacted to your post`;
}

/* Admin ----------------------------------------------------------------- */

export const adminSpaceSchema = communitySpaceRefSchema.extend({
  description: z.string(),
  type: spaceTypeSchema,
  access: spaceAccessSchema.nullable(),
  accessSentence: z.string(),
  groupId: z.string().nullable(),
  position: z.number().int(),
  posts: z.number().int(),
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
});
export type AdminCommunity = z.infer<typeof adminCommunitySchema>;
