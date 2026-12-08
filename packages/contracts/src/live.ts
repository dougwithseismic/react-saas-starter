/*
 * Who's on the site now (PRD 141, part A): Admin → Live and the Right now
 * strip on Admin → Overview, from first-party analytics.
 *
 * - A visitor is "now" with a stored browser event in the last
 *   `liveLimits.nowMinutes`. While a tab is visible, the analytics client
 *   sends an `engagement` beat at most once every `beatSeconds`, only where
 *   analytics is allowed, so a reader on one page stays "now".
 * - Visitors the opt-in cookie banner hasn't had a yes from are counted,
 *   never listed: their tab says it's open (`presenceSchema`) with a random
 *   number held in the page's memory, nothing else, and the server keeps
 *   the count in memory alone.
 * - Today is the UTC day, as in Admin → Analytics.
 */
import { z } from "zod";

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
  /** Minutes the on-the-site chart looks back over. */
  trendMinutes: 30,
} as const;

/**
 * An unlisted visitor's tab (no yes from the opt-in banner): a random id
 * made when the page loaded and kept in its memory only, and `left` when
 * the tab closes or the visitor says yes (and is listed from then on).
 */
export const presenceSchema = z.object({
  tab: z.string().uuid(),
  left: z.boolean().optional(),
});
export type Presence = z.infer<typeof presenceSchema>;

export const liveDevices = ["desktop", "tablet", "phone"] as const;
export type LiveDevice = (typeof liveDevices)[number];

const at = z.string();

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
 * event in the 5 minutes before, as now is counted. The last is now, so it
 * matches `listed` and `unlisted`.
 */
export const liveMinuteSchema = z.object({
  at,
  listed: z.number().int(),
  unlisted: z.number().int(),
});
export type LiveMinute = z.infer<typeof liveMinuteSchema>;

/** What one hour of today brought in, from the hour starting `at`. */
export const liveHourSchema = tally.extend({ at });
export type LiveHour = z.infer<typeof liveHourSchema>;

export const adminLiveSchema = z.object({
  at,
  /** Everyone on the site now: listed and unlisted. */
  visitors: z.number().int(),
  /** Those who allowed analytics (all of them, though `rows` stops at 200). */
  listed: z.number().int(),
  /** Tabs open without a yes from the opt-in banner: counted, not listed. */
  unlisted: z.number().int(),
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
