/*
 * Who's on the site now (PRD 141, part A): Admin → Live and the Right now
 * strip on Admin → Overview, from first-party analytics.
 *
 * - A visitor is "now" with a stored browser event in the last
 *   `liveLimits.nowMinutes`. While a tab is visible, the analytics client
 *   sends an `engagement` beat at most once every `beatSeconds`, only where
 *   analytics is allowed and only while the visit's session is live, so a
 *   reader on one page stays "now". Beats have their own endpoint and
 *   budget (`liveBeatSchema`) and never extend the session.
 * - Tabs of visitors who haven't answered the opt-in cookie banner are
 *   counted apart, never listed: the tab says it's open (`presenceSchema`)
 *   with a random number held in the page's memory, nothing else, and the
 *   server keeps the count in memory alone. They're tabs, not people, so
 *   they're never added to the visitors. A no sends nothing.
 * - Today is the UTC day, as in Admin → Analytics.
 *
 * Part B: open chats in the strip, Say hi from a row of Live into that
 * visitor's chat bubble (never an email), and the team's presence for the
 * bubble ("We're here" while an admin has the admin open).
 */
import { z } from "zod";
import { supportLimits, supportMeSchema, supportPagePath } from "./support.js";

export const liveLimits = {
  /** A visitor with an event this recent is on the site now, in minutes. */
  nowMinutes: 5,
  /** The most often a visible tab says it's still there, in seconds. */
  beatSeconds: 60,
  /** Visitors Admin → Live lists at most, the most recently seen first. */
  rows: 200,
  /** How often Admin → Live asks again, in milliseconds. */
  refreshMs: 10_000,
  /** How often the Right now strip asks again, in milliseconds. */
  stripRefreshMs: 30_000,
  /** Unlisted tabs the server keeps count of at most. */
  tabs: 10_000,
  /**
   * Unlisted tabs kept from one address (an IPv6 /64 as one): past this
   * its longest unheard goes, so one source can't push the rest out.
   */
  tabsPerBlock: 20,
  /** Minutes the on-the-site chart looks back over. */
  trendMinutes: 30,
} as const;

/**
 * An unlisted visitor's tab (the opt-in banner not answered yet): a random
 * id made when the page loaded and kept in its memory only, and `left` when
 * the tab closes or the visitor answers. `site`: the tab is on a site page,
 * not the app or the admin screens, which is all the read-only demo counts
 * on.
 */
export const presenceSchema = z.object({
  tab: z.string().uuid(),
  left: z.boolean().optional(),
  site: z.boolean().optional(),
});
export type Presence = z.infer<typeof presenceSchema>;

/**
 * The beat (`engagement`): the page at `path` stayed visible another
 * minute, in the visit `sessionId`, read from the browser without moving
 * the session's idle clock. Its own endpoint, so beats never spend the
 * events' budget.
 */
export const liveBeatSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  path: z.string().max(1200),
});
export type LiveBeat = z.infer<typeof liveBeatSchema>;

export const liveDevices = ["desktop", "tablet", "phone"] as const;
export type LiveDevice = (typeof liveDevices)[number];

const at = z.string();

/**
 * Say hi on a row of Live (part B): whether the chat bubble shows on their
 * page (`can`), a hello said to them lately, waiting for their tab or
 * opened in their bubble as `conversationId`, and the conversation they
 * already have open with the team (`openChat`), to answer in Admin →
 * Support rather than say hi over it.
 */
export const liveHelloStateSchema = z.object({
  can: z.boolean(),
  said: z.enum(["waiting", "opened"]).nullable(),
  conversationId: z.string().nullable(),
  openChat: z.string().nullable(),
});
export type LiveHelloState = z.infer<typeof liveHelloStateSchema>;

/** One visitor on the site now, who allowed analytics. */
export const liveVisitorSchema = z.object({
  /** Their visit (the browser session): stable while they stay. */
  id: z.string(),
  /** The page they're on: the path of their latest event. */
  path: z.string().nullable(),
  /** Pages viewed this visit. */
  pages: z.number().int(),
  /** Where this visit came from: a campaign, else the referring site. */
  campaign: z.string().nullable(),
  referrer: z.string().nullable(),
  /** From the country header Site settings names; null when not known. */
  country: z.string().nullable(),
  device: z.enum(liveDevices).nullable(),
  /** The visit's first event and their latest. */
  startedAt: at,
  lastSeenAt: at,
  /** Signed in: who, their plan and their workspace. */
  user: z
    .object({
      id: z.string(),
      name: z.string(),
      plan: z.string().nullable(),
      organisation: z.object({ id: z.string(), name: z.string() }).nullable(),
    })
    .nullable(),
  /** Say hi (part B); absent where support isn't set up. */
  hello: liveHelloStateSchema.optional(),
});
export type LiveVisitor = z.infer<typeof liveVisitorSchema>;

const amounts = z.array(
  z.object({ currency: z.string(), amount: z.number().int() }),
);

const tally = z.object({
  /** `account.created` events, as Analytics' events table counts them. */
  signUps: z.number().int(),
  /** Store orders paid and their takings less refunds, as Analytics → Store. */
  orders: z.number().int(),
  revenue: amounts,
});

/**
 * On the site at `at`, the end of one minute of the clock: visitors with an
 * event in the 5 minutes before, as now is counted, and unlisted tabs open
 * then. The last is now, so it matches `visitors` and `unlistedTabs`.
 */
export const liveMinuteSchema = z.object({
  at,
  visitors: z.number().int(),
  unlistedTabs: z.number().int(),
});
export type LiveMinute = z.infer<typeof liveMinuteSchema>;

/** What one hour of today brought in, from the hour starting `at`. */
export const liveHourSchema = tally.extend({ at });
export type LiveHour = z.infer<typeof liveHourSchema>;

export const adminLiveSchema = z.object({
  at,
  /**
   * Visitors on the site now who allowed analytics, each counted once (all
   * of them, though `rows` stops at 200).
   */
  visitors: z.number().int(),
  /**
   * Pages open in tabs whose visitor hasn't answered the opt-in banner:
   * counted per tab, not per person, so never added to `visitors`.
   */
  unlistedTabs: z.number().int(),
  rows: z.array(liveVisitorSchema),
  /** Today, the UTC day, counted as Admin → Analytics counts it. */
  today: tally,
  /** Yesterday up to this time of day, to set today beside. */
  yesterday: tally,
  trend: z.object({
    /** The last `liveLimits.trendMinutes` minutes, oldest first. */
    minutes: z.array(liveMinuteSchema),
    /** Today's hours so far, oldest first; the last is still under way. */
    hours: z.array(liveHourSchema),
  }),
  /** A community event on now, the one that started first. */
  event: z.object({ id: z.string(), title: z.string(), endsAt: at }).nullable(),
  /** The newest incident /status shows as open. */
  incident: z
    .object({
      id: z.string(),
      title: z.string(),
      impact: z.string(),
      status: z.string(),
    })
    .nullable(),
  /** Conversations waiting for a reply: null until support is set up. */
  openChats: z.number().int().nullable(),
});
export type AdminLive = z.infer<typeof adminLiveSchema>;

/* Part B: chats from Live, and the team's presence -------------------- */

export const liveChatLimits = {
  /** An admin with the admin open this recently is "here" (ms). */
  hereMs: 2 * 60_000,
  /** How often an admin's open admin says so (ms). */
  hereEveryMs: 60_000,
  /** A hello waits this long for the visitor's tab to take it (minutes). */
  helloMinutes: 30,
  /** Hellos one admin may say in a minute. */
  hellosPerMinute: 10,
  /** Hellos one server keeps at once, at most. */
  hellos: 1000,
  /** The peek above the chat button shows this much of a hello. */
  peek: 140,
} as const;

/**
 * The app shell's screens by path (PRD 140), where the chat bubble shows to
 * someone signed in while Chat in the app is on: the web decides by its
 * routes (support/surface.ts), Live by these. Every route under the app
 * shell is under one of them.
 */
export const supportAppPaths = [
  "/dashboard",
  "/account",
  "/organisation",
  "/affiliates",
  "/invitations",
  "/app",
] as const;

/**
 * Whether the app's bubble shows on this path: an app screen, never the
 * app's Support page or one under it (it is the chat).
 */
export function supportAppPathShows(path: string) {
  const under = (prefix: string) =>
    path === prefix || path.startsWith(`${prefix}/`);
  return !under(supportPagePath) && supportAppPaths.some(under);
}

/** What Say hi offers to send, before the admin changes it. */
export const liveHelloDefault = "Hi! Anything we can help you with?";

/** `POST /api/admin/live/hello`: Say hi to a visitor listed in Live. */
export const liveHelloSchema = z.object({
  /** The row's id in Admin → Live (their visit, else their visitor id). */
  visitor: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  body: z.string().trim().min(1).max(supportLimits.body),
});
export type LiveHello = z.infer<typeof liveHelloSchema>;

/**
 * `POST /api/events/beat` answers 204, or 200 with this when the team said
 * hi to this browser and the hello is waiting for its bubble.
 */
export const liveBeatAnswerSchema = z.object({ hello: z.boolean() });

/**
 * `POST /api/support/hello`: the bubble takes the hello waiting for this
 * browser (`hello`), and the bubble's state after it.
 */
export const supportHelloAnswerSchema = z.object({
  hello: z.boolean(),
  me: supportMeSchema,
});
export type SupportHelloAnswer = z.infer<typeof supportHelloAnswerSchema>;
